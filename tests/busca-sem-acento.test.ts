import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Busca sem acento nas consultas ao banco.
 *
 * O Postgres só ignora caixa; quem ignora acento é a consulta de ids de
 * `@/lib/busca-banco`. Aqui se confere o que vai para o banco e, principalmente,
 * que os ids NUNCA substituem as regras de quem pode ver o quê.
 */
const { prismaMock } = vi.hoisted(() => {
  const tabela = () => ({
    count: vi.fn(async () => 0),
    findMany: vi.fn(async (): Promise<unknown[]> => []),
    groupBy: vi.fn(async () => []),
  });
  return {
    prismaMock: {
      $queryRaw: vi.fn(),
      projeto: tabela(),
      edital: tabela(),
      post: tabela(),
      documentoKb: tabela(),
    },
  };
});
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock, db: prismaMock }));

import { idsComTermo } from '@/lib/busca-banco';
import { buscarGlobal } from '@/lib/busca';
import { listProjetosPublicos } from '@/lib/projetos-publicos';
import { listarDocumentosDoIndice } from '@/lib/indice-conteudos';
import { algumContemTermo } from '@/lib/busca-filtros';

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$queryRaw.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
});

describe('idsComTermo', () => {
  it('manda o termo sem acento e em minúsculas, sempre como parâmetro', async () => {
    expect(await idsComTermo('Projeto', ['nome', 'area'], ' EXTENSÃO ')).toEqual(['a', 'b']);

    const consulta = prismaMock.$queryRaw.mock.calls[0][0];
    expect(consulta.values).toContain('extensao');
    expect(consulta.sql).toContain('"nome"');
    expect(consulta.sql).toContain('"area"');
    expect(consulta.sql).not.toContain('extensao');
  });

  it('termo vazio não consulta o banco nem casa com tudo', async () => {
    expect(await idsComTermo('Projeto', ['nome'], '  ')).toEqual([]);
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('consultas que usam os ids mantêm a visibilidade pública', () => {
  it('busca geral', async () => {
    await buscarGlobal('extensao');

    const publicado = { review_status: 'PUBLICADO', deleted_at: null };
    const id = { in: ['a', 'b'] };
    expect(prismaMock.projeto.count).toHaveBeenCalledWith({ where: { ...publicado, id } });
    expect(prismaMock.edital.count).toHaveBeenCalledWith({ where: { ...publicado, id } });
    expect(prismaMock.post.count).toHaveBeenCalledWith({
      where: { status: 'PUBLICADO', projeto: publicado, id },
    });
  });

  it('listagem de projetos', async () => {
    await listProjetosPublicos({ q: 'extensao', area: 'Pesquisa' });

    expect(prismaMock.projeto.count).toHaveBeenCalledWith({
      where: { review_status: 'PUBLICADO', deleted_at: null, area: 'Pesquisa', id: { in: ['a', 'b'] } },
    });
  });

  it('listagem de projetos sem busca não faz a consulta extra', async () => {
    await listProjetosPublicos({ area: 'Pesquisa' });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('índice da IFizinha', async () => {
    await listarDocumentosDoIndice({ busca: 'resolucao' });

    expect(prismaMock.documentoKb.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ ativo: true, id: { in: ['a', 'b'] } }),
    });
  });
});

describe('algumContemTermo (filtros das telas de admin e professor)', () => {
  it('ignora acento e caixa em qualquer um dos campos', () => {
    expect(algumContemTermo(['João Gonçalves', 'x@y.z'], 'joao')).toBe(true);
    expect(algumContemTermo(['Joao Goncalves', null], 'GONÇALVES')).toBe(true);
    expect(algumContemTermo(['Maria', undefined], 'joao')).toBe(false);
  });

  it('campo de busca vazio mostra tudo', () => {
    expect(algumContemTermo(['Maria'], '')).toBe(true);
    expect(algumContemTermo([null], '  ')).toBe(true);
  });
});
