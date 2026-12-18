import { describe, expect, it } from 'vitest';
import { anosDosEventos, casaComBusca, chaveDoMes, diaDaAgenda, intervaloDoPeriodo, lerPeriodo, noIntervalo } from '@/lib/agenda-periodo';
import { dataCivil } from '@/lib/chat-atualidade';

const hoje = new Date('2026-12-15T12:00:00Z');
const ev = (data: string, dataFim: string | null = null) => ({
  data: `${data}T15:00:00.000Z`,
  dataFim: dataFim ? `${dataFim}T15:00:00.000Z` : null,
});
const passa = (periodo: string, e: ReturnType<typeof ev>) =>
  noIntervalo(e, intervaloDoPeriodo(lerPeriodo(periodo), hoje));

describe('período da agenda', () => {
  it('lista os anos que têm evento, em ordem e sem repetir', () => {
    expect(anosDosEventos([ev('2027-02-03'), ev('2026-03-01'), ev('2027-12-31'), ev('2028-01-01')])).toEqual([2026, 2027, 2028]);
    expect(anosDosEventos([])).toEqual([]);
  });

  it('inclui o ano em que um evento termina', () => {
    expect(anosDosEventos([ev('2026-12-20', '2027-01-31')])).toEqual([2026, 2027]);
  });

  it('filtra pelo ano escolhido, do primeiro ao último dia', () => {
    expect(passa('2027', ev('2027-01-01'))).toBe(true);
    expect(passa('2027', ev('2027-12-31'))).toBe(true);
    expect(passa('2027', ev('2026-12-31'))).toBe(false);
    expect(passa('2027', ev('2028-01-01'))).toBe(false);
  });

  it('evento que atravessa a virada aparece nos dois anos', () => {
    const ferias = ev('2026-12-20', '2027-01-31');
    expect(passa('2026', ferias)).toBe(true);
    expect(passa('2027', ferias)).toBe(true);
  });

  it('próximos 60 dias: inclui hoje e o que está em andamento, e para no limite', () => {
    expect(passa('proximos', ev('2026-12-15'))).toBe(true);
    expect(passa('proximos', ev('2026-12-01', '2026-12-20'))).toBe(true);
    expect(passa('proximos', ev('2026-12-14'))).toBe(false);
    expect(passa('proximos', ev('2027-02-13'))).toBe(true);
    expect(passa('proximos', ev('2027-02-14'))).toBe(false);
  });

  it('este mês', () => {
    expect(passa('mes', ev('2026-12-31'))).toBe(true);
    expect(passa('mes', ev('2027-12-10'))).toBe(false);
  });

  it('lê o parâmetro da URL: "ano" é o ano atual; valor desconhecido não filtra', () => {
    expect(passa('ano', ev('2026-05-01'))).toBe(true);
    expect(passa('ano', ev('2027-05-01'))).toBe(false);
    expect(lerPeriodo('2027')).toBe(2027);
    expect(lerPeriodo(null)).toBe('tudo');
    expect(lerPeriodo('20271')).toBe('tudo');
    expect(passa('tudo', ev('2031-05-01'))).toBe(true);
  });

  it('a chave do mês ordena em ordem de calendário (nov/dez depois de março)', () => {
    const chaves = ['2027-01-05', '2026-11-02', '2026-03-01', '2026-12-25'].map((d) => chaveDoMes(ev(d).data)).sort();
    expect(chaves).toEqual(['2026-03', '2026-11', '2026-12', '2027-01']);
  });
});

describe('dia mostrado na agenda', () => {
  it('prazo gravado às 23:59 de Brasília fica no próprio dia, não no seguinte', () => {
    expect(diaDaAgenda(new Date('2026-12-24T02:59:59Z'))).toBe('2026-12-23T12:00:00.000Z');
    expect(dataCivil(new Date('2026-12-24T02:59:59Z'))).toBe('2026-12-23'); // o que a IFizinha responde
  });

  it('eventos do calendário (meio-dia de Brasília) e inscrições (8h) não mudam', () => {
    expect(diaDaAgenda(new Date('2027-02-03T15:00:00Z'))).toBe('2027-02-03T12:00:00.000Z');
    expect(diaDaAgenda(new Date('2026-10-21T11:00:00Z'))).toBe('2026-10-21T12:00:00.000Z');
  });

  it('prazo em 31/12 continua no ano certo', () => {
    expect(anosDosEventos([{ data: diaDaAgenda(new Date('2027-01-01T02:59:59Z')), dataFim: null }])).toEqual([2026]);
  });
});

describe('busca por texto (tela e .ics)', () => {
  const evento = {
    titulo: 'REMATRÍCULA DOS ESTUDANTES', descricao: null, categoria: 'Prazo / edital / burocracia',
    subcategoria: null, publicoAlvo: 'Alunos', nivel: 'Graduação', local: null,
  };

  it('procura em título, categoria, público e nível, sem diferenciar maiúsculas', () => {
    expect(casaComBusca(evento, 'rematrícula')).toBe(true);
    expect(casaComBusca(evento, '  GRADUAÇÃO ')).toBe(true);
    expect(casaComBusca(evento, 'feriado')).toBe(false);
  });

  it('não diferencia acentos, nem no que foi digitado nem no evento', () => {
    expect(casaComBusca(evento, 'rematricula')).toBe(true);
    expect(casaComBusca(evento, 'Graduacao')).toBe(true);
    expect(casaComBusca({ ...evento, titulo: 'Recuperacao' }, 'RECUPERAÇÃO')).toBe(true);
  });

  it('busca vazia não filtra', () => {
    expect(casaComBusca(evento, '   ')).toBe(true);
    expect(casaComBusca(evento, null)).toBe(true);
  });
});
