#!/usr/bin/env python3
"""Gera o Calendário 2027 (importação da Agenda + arquivos .ics do Google Agenda).

Entrada: os dois PDFs oficiais do campus (técnicos e graduação). As tabelas são
lidas com pdfplumber e cruzadas: o que tem mesmo evento e mesma data nos dois vira
UM evento "Geral / Campus"; o que só existe (ou tem data diferente) em um deles sai
separado e identificado no título e no campo `nivel`.

Uso: python tools/gerar-calendario-2027.py <tecnicos.pdf> <graduacao.pdf> [destino]
Requer: pip install pdfplumber
"""
import calendar
import csv
import json
import os
import re
import sys
import unicodedata
from datetime import date, datetime, timedelta, timezone

import pdfplumber

ANO = 2027
MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto",
         "Setembro", "Outubro", "Novembro", "Dezembro"]
COLUNAS = ["ref", "tipo", "titulo", "descricao", "data", "dataFim", "categoria", "subcategoria",
           "publico", "nivel", "natureza", "interessaAlunos", "interessaProfessores", "local"]
GERAL = "Geral / Campus"
VALE = {"T": "cursos técnicos (integrado e subsequente)", "G": "cursos de graduação"}


def extrair(caminho):
    """[(inicio, fim, texto)] na ordem do PDF."""
    linhas = []
    ajustes = {"snap_tolerance": 0.8, "join_tolerance": 0.8, "intersection_tolerance": 2, "edge_min_length": 4}
    with pdfplumber.open(caminho) as pdf:
        for pagina in pdf.pages[:3]:
            titulos = sorted((p["top"], p["text"]) for p in pagina.extract_words()
                             if p["text"] in MESES and p["x0"] > 300)
            for tabela in pagina.find_tables(ajustes):
                x0, topo, _, base = tabela.bbox
                acima = [t for t in titulos if t[0] < topo + 5]
                if x0 < 200 or base - topo > 400 or not acima:
                    continue
                mes = MESES.index(acima[-1][1]) + 1
                dias = None
                for celulas in tabela.extract():
                    celulas = [(c or "").replace("\n", " ").strip() for c in celulas]
                    if len(celulas) != 2:
                        continue
                    dias = celulas[0] or dias
                    if celulas[1]:
                        n = [int(x) for x in re.findall(r"\d+", dias)]
                        if "planejamento" in celulas[1].lower():
                            # "8 a 29" aqui são dois dias soltos, não um período
                            # (confirmado pelo campus em 15/12/2026).
                            linhas += [(date(ANO, mes, d), date(ANO, mes, d), celulas[1]) for d in n]
                            continue
                        linhas.append((date(ANO, mes, n[0]), date(ANO, mes, n[-1]), celulas[1]))
    return linhas


def sem_acento(t):
    return unicodedata.normalize("NFD", t).encode("ascii", "ignore").decode().lower()


def chave(texto):
    """Iguala as pequenas diferenças de redação entre os dois PDFs."""
    t = sem_acento(texto.replace("—", " "))
    t = re.sub(r"\b(do|da) (?=[12]o? ?semestre)", "", t.replace("º", ""))
    t = re.sub(r"pedagogica geral", "pedagogica", t)
    t = re.sub(r"1 semestre 2028$", "1 semestre", t)
    t = re.sub(r"historia +marco$", "historia", t)
    t = re.sub(r"replanejamento coletivo( \(4h\))?", "replanejamento coletivo", t)
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def unir_meses(linhas):
    """Um período que o PDF parte na virada do mês volta a ser um só."""
    saida = []
    for inicio, fim, texto in linhas:
        for item in saida:
            ultimo = calendar.monthrange(ANO, item[1].month)[1]
            if (chave(item[2]) == chave(texto) and item[1].day == ultimo
                    and inicio == item[1] + timedelta(days=1)):
                item[1] = fim
                break
        else:
            saida.append([inicio, fim, texto])
    return [tuple(i) for i in saida]


AP, PROF, GEST = "Alunos e professores", "Professores / servidores", "Professores / gestão"
FER, PRA, PED, ATI, CUR = ("Feriado / recesso / férias", "Prazo / edital / burocracia",
                           "Gestão pedagógica / docente", "Atividade acadêmica", "Evento específico de curso")
COM = "Data comemorativa / institucional"
# (regex, tipo, categoria, subcategoria, público, natureza, alunos?, professores?) — a 1ª que casar vale.
# Mesma classificação usada no calendário de 2026.
REGRAS = [
    (r"sabado letivo|alusao", "LETIVO_INICIO_FIM", ATI, "Calendário letivo", AP, "Participação / calendário", 1, 1),
    (r"^(inicio|termino) (\d|\d etapa)", "LETIVO_INICIO_FIM", ATI, "Calendário letivo", AP, "Participação / calendário", 1, 1),
    (r"ferias docentes", "RECESSO", FER, "Férias escolares/docentes", PROF, "Informativo", 0, 1),
    (r"ferias escolares", "RECESSO", FER, "Férias escolares/docentes", AP, "Informativo", 1, 1),
    (r"confraternizacao|paixao|tiradentes|dia do trabalho|feriado|independencia|aparecida|finados|proclamacao|zumbi|natal$",
     "FERIADO", FER, "Feriado", AP, "Informativo", 1, 1),
    (r"recesso", "RECESSO", FER, "Recesso", AP, "Informativo", 1, 1),
    (r"rematricula|ajuste de matriculas", "INSCRICAO", PRA, "Matrícula / rematrícula", "Alunos", "Ação do estudante", 1, 0),
    (r"trancamento|prazo de cancelamento|aproveitamento|revisao de resultados finais \d",
     "PRAZO_EDITAL", PRA, "Vida acadêmica do estudante", "Alunos", "Ação do estudante", 1, 0),
    (r"vagas a proens", "PRAZO_EDITAL", PRA, "Edital / processo seletivo", GEST, "Ação do professor / gestão", 0, 1),
    (r"editais", "PRAZO_EDITAL", PRA, "Edital / processo seletivo", "Alunos / candidatos", "Acompanhar edital / oportunidade", 1, 0),
    (r"entrega do (plano|pit|rit)", "PRAZO_EDITAL", PRA, "Entrega docente", GEST, "Ação do professor / gestão", 0, 1),
    (r"diarios de classe", "RESULTADO", PRA, "Resultados / registros acadêmicos", GEST, "Ação do professor / gestão", 0, 1),
    (r"prazo de lancamento", "RESULTADO", PRA, "Resultados / registros acadêmicos", GEST, "Ação do professor / informação ao aluno", 1, 1),
    (r"conselho de classe", "CONSELHO_CLASSE", PED, "Conselho de classe", PROF, "Ação / participação docente", 0, 1),
    (r"formacao pedagogica", "FORMACAO", PED, "Formação pedagógica", PROF, "Ação / participação docente", 0, 1),
    (r"planejamento", "REUNIAO", PED, "Planejamento coletivo", PROF, "Ação / participação docente", 0, 1),
    (r"reuniao pedagogica", "REUNIAO", PED, "Reunião pedagógica", PROF, "Ação / participação docente", 0, 1),
    (r"reuniao com familiares", "REUNIAO", PED, "Reunião com responsáveis", "Alunos, responsáveis e professores", "Participação / reunião", 1, 1),
    (r"egressos|semana de sistemas", "EVENTO_PROJETO", CUR, "Evento de curso / egressos", AP, "Participação / atividade", 1, 1),
    (r"olimpiada", "EVENTO_CAMPUS", ATI, "Evento esportivo / competição", AP, "Participação / calendário", 1, 1),
    (r"mostra de cursos|estagios$", "EVENTO_ACADEMICO", ATI, "Mostra / orientação acadêmica", AP, "Participação / calendário", 1, 1),
    (r"fecipe|mostra de arte|semana cultural|eventos de ensino", "EVENTO_ACADEMICO", ATI,
     "Evento acadêmico / científico / cultural", AP, "Participação / calendário", 1, 1),
    (r"^dia |semana|^mes |^lei |criacao do ifpr", "EVENTO_CAMPUS", COM, COM, "Comunidade acadêmica", "Informativo", 1, 1),
]


def montar(inicio, fim, texto, origem):
    k = chave(texto)
    regra = next((r for r in REGRAS if re.search(r[0], k)), None)
    if not regra:
        raise SystemExit(f"sem classificação: {texto}")
    _, tipo, cat, sub, publico, natureza, alunos, profs = regra

    if origem == "TG":
        nivel, vale = GERAL, "todos os cursos do campus"
    elif "integrado" in k:
        nivel, vale = "Cursos Técnicos Integrados", "cursos técnicos integrados"
    elif "subsequente" in k:
        nivel, vale = "Cursos Técnicos Subsequentes", "cursos técnicos subsequentes"
    else:
        nivel, vale = {"T": "Cursos Técnicos", "G": "Graduação"}[origem], VALE[origem]
    for trecho, curso in (("sistemas de informacao", "Sistemas de Informação"), ("fisica", "Física"),
                          ("agronomica", "Engenharia Agronômica")):
        if origem == "G" and trecho in k:
            nivel, vale = curso, f"{curso} (graduação)"

    titulo = re.sub(r"\s*—\s*março$", "", texto)
    if re.search("alusao", k):
        titulo = f"Sábado letivo — {titulo}"
    titulo = re.sub(r"\s*\[(Técnico \w+)\]$", r" — \1", titulo)
    if origem != "TG" and not re.search(r"tecnico|graduacao", chave(titulo)) and nivel in ("Cursos Técnicos", "Graduação"):
        titulo += f" — {nivel}"
    slug = re.sub(r"[^a-z0-9]+", "-", sem_acento(titulo)).strip("-")
    return {
        "ref": f"cal2027-{origem.lower()}-{inicio:%m%d}-{slug}",
        "tipo": tipo, "titulo": titulo.upper(), "descricao": f"Calendário Acadêmico {ANO}. Vale para: {vale}.",
        "data": inicio.strftime("%d/%m/%Y"), "dataFim": "" if fim == inicio else fim.strftime("%d/%m/%Y"),
        "categoria": cat, "subcategoria": sub, "publico": publico, "nivel": nivel, "natureza": natureza,
        "interessaAlunos": "Sim" if alunos else "Não", "interessaProfessores": "Sim" if profs else "Não", "local": "",
        "_i": inicio, "_f": fim, "_o": origem,
    }


def gerar_ics(eventos, nome):
    def esc(t):
        return t.replace("\\", "\\\\").replace(";", r"\;").replace(",", "\\,")

    def dobrar(linha):  # RFC 5545: no máximo 75 octetos por linha
        partes, atual = [], ""
        for c in linha:
            if len((atual + c).encode()) > 74:
                partes.append(atual)
                atual = " "
            atual += c
        return "\r\n".join(partes + [atual])

    agora = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    linhas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Portal Conecta IFPR//Calendario 2027//PT",
              "CALSCALE:GREGORIAN", "METHOD:PUBLISH", f"X-WR-CALNAME:{nome}", "X-WR-TIMEZONE:America/Sao_Paulo"]
    for e in eventos:
        linhas += ["BEGIN:VEVENT", f"UID:{e['ref']}@portal-conecta-ifpr", f"DTSTAMP:{agora}",
                   f"DTSTART;VALUE=DATE:{e['_i']:%Y%m%d}",
                   f"DTEND;VALUE=DATE:{e['_f'] + timedelta(days=1):%Y%m%d}",  # fim exclusivo
                   f"SUMMARY:{esc(e['titulo'])}", f"DESCRIPTION:{esc(e['descricao'])}",
                   f"CATEGORIES:{esc(e['categoria'])}", "TRANSP:TRANSPARENT", "END:VEVENT"]
    return "\r\n".join(map(dobrar, linhas + ["END:VCALENDAR"])) + "\r\n"


def main():
    destino = sys.argv[3] if len(sys.argv) > 3 else os.path.join("public", "modelos")
    tec, gra = (unir_meses(extrair(p)) for p in sys.argv[1:3])
    indice_g = {(i, f, chave(t)): t for i, f, t in gra}
    eventos, comuns = [], set()
    for i, f, t in tec:
        k = (i, f, chave(t))
        if k in indice_g:
            comuns.add(k)
            t = max(t, indice_g[k], key=lambda x: ("2028" in x, "4h" in x, x == t))
        eventos.append(montar(i, f, t, "TG" if k in indice_g else "T"))
    eventos += [montar(i, f, t, "G") for i, f, t in gra if (i, f, chave(t)) not in comuns]
    eventos.sort(key=lambda e: (e["_i"], e["_f"], e["_o"] != "TG", e["titulo"]))
    refs = [e["ref"] for e in eventos]
    assert len(refs) == len(set(refs)), "ref repetida"

    base = os.path.join(destino, f"calendario-ifpr-ivaipora-{ANO}")
    limpos = [{c: e[c] for c in COLUNAS} for e in eventos]
    with open(base + ".csv", "w", newline="", encoding="utf-8-sig") as arq:
        w = csv.DictWriter(arq, fieldnames=COLUNAS, delimiter=";")
        w.writeheader()
        w.writerows(limpos)
    with open(base + ".json", "w", encoding="utf-8") as arq:
        json.dump(limpos, arq, ensure_ascii=False, indent=2)
    for sufixo, nome, filtro in (("tecnicos", "Técnicos", "T"), ("graduacao", "Graduação", "G"), ("completo", "Completo", "TG")):
        sel = [e for e in eventos if set(e["_o"]) & set(filtro)]
        with open(f"{base}-{sufixo}.ics", "w", newline="", encoding="utf-8") as arq:
            arq.write(gerar_ics(sel, f"IFPR Ivaiporã {ANO} - {nome}"))
        print(f"ics {sufixo}: {len(sel)}")
    print(f"linhas (já unidas): técnico {len(tec)} | graduação {len(gra)} | comuns {len(comuns)} | total {len(eventos)}")


if __name__ == "__main__":
    main()
