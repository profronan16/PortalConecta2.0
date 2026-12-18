import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { semAcento } from '@/lib/busca-filtros';

/** Tabelas e colunas pesquisáveis (nomes reais no banco). */
type ColunasPorTabela = {
  Projeto: 'nome' | 'descricao' | 'coordenador' | 'area';
  Edital: 'titulo' | 'resumo' | 'numero';
  Post: 'titulo' | 'resumo' | 'conteudo';
  User: 'name' | 'suapNome' | 'email' | 'matricula';
  documentos_kb: 'titulo';
};

/** Diacríticos combinantes: a mesma faixa que `semAcento` remove no JS. */
const DIACRITICOS = '[\u0300-\u036f]';

/**
 * Ids das linhas em que alguma das colunas contém o termo, ignorando acentos e
 * caixa. É a versão em SQL de `contemTermo`.
 *
 * Existe porque o `mode: 'insensitive'` do Prisma só ignora caixa. A conta é
 * feita com funções nativas do Postgres (`normalize`), sem a extensão
 * `unaccent`, que exigiria migração.
 *
 * ATENÇÃO: aqui não há regra de visibilidade. Use o resultado em
 * `id: { in: ids }` JUNTO com o `where` de permissão/publicação da tela.
 */
export async function idsComTermo<T extends keyof ColunasPorTabela>(
  tabela: T,
  colunas: readonly ColunasPorTabela[T][],
  termo: string,
): Promise<string[]> {
  const alvo = semAcento(termo.trim());
  if (!alvo) return [];

  // `Prisma.raw` só recebe nomes fixos do tipo acima; o termo vai como parâmetro.
  // `strpos` em vez de LIKE: "%" e "_" digitados valem como texto comum.
  const condicoes = colunas.map(
    (coluna) =>
      Prisma.sql`strpos(lower(regexp_replace(normalize(${Prisma.raw(`"${coluna}"`)}, NFD), ${DIACRITICOS}, '', 'g')), ${alvo}) > 0`,
  );
  const linhas = await prisma.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT id FROM ${Prisma.raw(`"${tabela}"`)} WHERE ${Prisma.join(condicoes, ' OR ')}`,
  );
  return linhas.map((linha) => linha.id);
}
