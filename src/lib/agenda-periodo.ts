/**
 * Período da agenda ("próximos 60 dias", "este mês", um ano ou tudo) e busca por texto.
 *
 * A regra fica aqui porque a tela (`AgendaExplorer`) e a exportação
 * (`/api/events/ics`) precisam concordar: o arquivo sai igual ao que se vê.
 *
 * Os anos não são fixos: saem dos próprios eventos. Importou o calendário de
 * 2028, o botão "2028" aparece sozinho.
 */

import { contemTermo } from '@/lib/busca-filtros';
import { chaveDoDiaBrasil } from '@/lib/datas';

/** Um número é um ano (ex.: 2027). */
export type Periodo = 'proximos' | 'mes' | 'ano' | 'tudo' | number;

type Datas = { data: string; dataFim: string | null };

/** Primeiro e último dia (AAAA-MM-DD), os dois incluídos. */
export type Intervalo = { de: string; ate: string };

const dia = (iso: string) => iso.slice(0, 10);

/**
 * O dia do evento no Brasil, ao meio-dia UTC, do jeito que a tela espera.
 *
 * Prazo de edital é gravado às 23:59 de Brasília, que em UTC já é o dia seguinte:
 * cortar o ISO direto mostrava "encerra 24/12" para um edital que encerra 23/12.
 */
export function diaDaAgenda(data: Date): string {
  return `${chaveDoDiaBrasil(data)}T12:00:00.000Z`;
}

export function anosDosEventos(eventos: Datas[]): number[] {
  const anos = new Set<number>();
  for (const evento of eventos) {
    const fim = Number((evento.dataFim ?? evento.data).slice(0, 4));
    for (let ano = Number(evento.data.slice(0, 4)); ano <= fim; ano++) anos.add(ano);
  }
  return [...anos].sort((a, b) => a - b);
}

/** Lê `?periodo=` da URL. Valor ausente ou desconhecido não filtra. */
export function lerPeriodo(valor: string | null): Periodo {
  if (valor === 'proximos' || valor === 'mes' || valor === 'ano') return valor;
  if (valor && /^\d{4}$/.test(valor)) return Number(valor);
  return 'tudo';
}

/** `hoje` é o dia de referência ao meio-dia UTC. `null` = sem limite de data. */
export function intervaloDoPeriodo(periodo: Periodo, hoje: Date): Intervalo | null {
  if (periodo === 'tudo') return null;

  if (periodo === 'proximos') {
    const limite = new Date(hoje);
    limite.setUTCDate(limite.getUTCDate() + 60);
    return { de: dia(hoje.toISOString()), ate: dia(limite.toISOString()) };
  }

  if (periodo === 'mes') {
    const mes = hoje.toISOString().slice(0, 7);
    const ultimo = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() + 1, 0, 12));
    return { de: `${mes}-01`, ate: dia(ultimo.toISOString()) };
  }

  const ano = String(periodo === 'ano' ? hoje.getUTCFullYear() : periodo).padStart(4, '0');
  return { de: `${ano}-01-01`, ate: `${ano}-12-31` };
}

/** Vale também para o evento em andamento: basta um dia dele cair no intervalo. */
export function noIntervalo(evento: Datas, intervalo: Intervalo | null): boolean {
  if (!intervalo) return true;
  return dia(evento.data) <= intervalo.ate && dia(evento.dataFim ?? evento.data) >= intervalo.de;
}

type Textos = Record<
  'titulo' | 'descricao' | 'categoria' | 'subcategoria' | 'publicoAlvo' | 'nivel' | 'local',
  string | null
>;

/** Busca por texto da agenda, sem diferenciar acentos nem maiúsculas. Vazia não filtra. */
export function casaComBusca(evento: Textos, busca: string | null): boolean {
  if (!busca?.trim()) return true;
  const texto = [evento.titulo, evento.descricao, evento.categoria, evento.subcategoria, evento.publicoAlvo, evento.nivel, evento.local]
    .map((texto) => texto ?? '')
    .join(' ');
  return contemTermo(texto, busca);
}

/** AAAA-MM, com zero à esquerda para a ordem alfabética ser a do calendário. */
export function chaveDoMes(iso: string): string {
  return iso.slice(0, 7);
}
