import { PrismaClient, MeasurementType, NumberMode } from '@prisma/client';

const prisma = new PrismaClient();

export const OFFICIAL_PILLARS = [
  {
    code: '01-lideranca',
    name: '01 Liderança',
    sortOrder: 1,
    colorLight: '#3B6FB6',
    colorDark: '#72A4E8',
  },
  {
    code: '02-construcao',
    name: '02 Construção',
    sortOrder: 2,
    colorLight: '#A95C30',
    colorDark: '#E09162',
  },
  {
    code: '03-financas',
    name: '03 Finanças',
    sortOrder: 3,
    colorLight: '#277A5D',
    colorDark: '#5CC29D',
  },
  {
    code: '04-relacionamento',
    name: '04 Relacionamento',
    sortOrder: 4,
    colorLight: '#8A5BA8',
    colorDark: '#BC8FDA',
  },
  {
    code: '05-novas-geracoes',
    name: '05 Novas Gerações',
    sortOrder: 5,
    colorLight: '#9A6410',
    colorDark: '#DFAA4B',
  },
  {
    code: '06-missionarios',
    name: '06 Missionários',
    sortOrder: 6,
    colorLight: '#B5475A',
    colorDark: '#E88294',
  },
] as const;

export const OFFICIAL_INDICATORS: ReadonlyArray<{
  pillarCode: string;
  code: string;
  name: string;
  sortOrder: number;
  measurementType: MeasurementType;
  numberMode?: NumberMode;
}> = [
  // 01 Liderança
  {
    pillarCode: '01-lideranca',
    code: '01-treinamentos',
    name: 'Treinamentos',
    sortOrder: 1,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '01-lideranca',
    code: '02-rede-discipulado',
    name: 'Rede de discipulado (quinz./mens.)',
    sortOrder: 2,
    measurementType: MeasurementType.RECURRENT,
  },

  // 02 Construção
  {
    pillarCode: '02-construcao',
    code: '03-igrejas-plantar',
    name: 'Igrejas a plantar',
    sortOrder: 3,
    measurementType: MeasurementType.CONSTRUCTION,
  },
  {
    pillarCode: '02-construcao',
    code: '04-igrejas-construir',
    name: 'Igrejas a construir',
    sortOrder: 4,
    measurementType: MeasurementType.CONSTRUCTION,
  },
  {
    pillarCode: '02-construcao',
    code: '05-igrejas-reformar',
    name: 'Igrejas a reformar',
    sortOrder: 5,
    measurementType: MeasurementType.CONSTRUCTION,
  },

  // 03 Finanças
  {
    pillarCode: '03-financas',
    code: '06-crescimento-dizimos',
    name: 'Crescimento % em dízimos',
    sortOrder: 6,
    measurementType: MeasurementType.PERCENTAGE,
  },
  {
    pillarCode: '03-financas',
    code: '07-crescimento-ofertas',
    name: 'Crescimento % em ofertas',
    sortOrder: 7,
    measurementType: MeasurementType.PERCENTAGE,
  },
  {
    pillarCode: '03-financas',
    code: '08-novos-dizimistas',
    name: 'Novos membros dizimistas',
    sortOrder: 8,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },
  {
    pillarCode: '03-financas',
    code: '09-novos-pactuantes',
    name: 'Novos membros pactuantes',
    sortOrder: 9,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },
  {
    pillarCode: '03-financas',
    code: '10-novos-7me',
    name: 'Novos membros 7me',
    sortOrder: 10,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },

  // 04 Relacionamento
  {
    pillarCode: '04-relacionamento',
    code: '11-movimento-oracao',
    name: 'Movimento de oração',
    sortOrder: 11,
    measurementType: MeasurementType.RECURRENT,
  },
  {
    pillarCode: '04-relacionamento',
    code: '12-mana',
    name: 'MANÁ (assinatura Lição ES)',
    sortOrder: 12,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.TOTAL,
  },

  // 05 Novas Gerações
  {
    pillarCode: '05-novas-geracoes',
    code: '13-escola-crista-ferias',
    name: 'Escola Cristã de Férias',
    sortOrder: 13,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '14-super-missionarios',
    name: 'Super Missionários',
    sortOrder: 14,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '15-classe-biblica-aventureiros',
    name: 'Classe bíblica — Aventureiros',
    sortOrder: 15,
    measurementType: MeasurementType.RECURRENT,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '16-classe-biblica-desbravadores',
    name: 'Classe bíblica — Desbravadores',
    sortOrder: 16,
    measurementType: MeasurementType.RECURRENT,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '17-calebes-projetos',
    name: 'Calebes e projetos',
    sortOrder: 17,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '18-comunidade-jovem',
    name: 'Comunidade Jovem',
    sortOrder: 18,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '19-novos-clubes-desbravadores',
    name: 'Novos Clubes — Desbravadores',
    sortOrder: 19,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },
  {
    pillarCode: '05-novas-geracoes',
    code: '20-novos-clubes-aventureiros',
    name: 'Novos Clubes — Aventureiros',
    sortOrder: 20,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },

  // 06 Missionários
  {
    pillarCode: '06-missionarios',
    code: '21-duplas-missionarias',
    name: 'Duplas missionárias (estudos e REDMI)',
    sortOrder: 21,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.TOTAL,
  },
  {
    pillarCode: '06-missionarios',
    code: '22-classes-biblicas-ciclos',
    name: 'Classes bíblicas por ciclos',
    sortOrder: 22,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '06-missionarios',
    code: '23-evangelismo-pastoral',
    name: 'Evangelismo pastoral (21 noites)',
    sortOrder: 23,
    measurementType: MeasurementType.ACTIONS,
  },
  {
    pillarCode: '06-missionarios',
    code: '24-lares-abertos',
    name: 'Lares abertos',
    sortOrder: 24,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.TOTAL,
  },
  {
    pillarCode: '06-missionarios',
    code: '25-pequenos-grupos',
    name: 'Pequenos Grupos (PGs)',
    sortOrder: 25,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.TOTAL,
  },
  {
    pillarCode: '06-missionarios',
    code: '26-estudos-biblicos',
    name: 'Estudos bíblicos realizados',
    sortOrder: 26,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },
  {
    pillarCode: '06-missionarios',
    code: '27-alvo-novos-discipulos',
    name: 'Alvo de novos discípulos',
    sortOrder: 27,
    measurementType: MeasurementType.NUMBER,
    numberMode: NumberMode.ACCUMULATED,
  },
];

export const OFFICIAL_MINISTRY_AREAS = [
  { code: 'jovem', name: 'Jovem', sortOrder: 1 },
  { code: 'musica', name: 'Música', sortOrder: 2 },
  { code: 'adolescentes-novas-geracoes', name: 'Adolescentes e Novas Gerações', sortOrder: 3 },
  { code: 'sonoplastia', name: 'Sonoplastia', sortOrder: 4 },
  { code: 'desbravadores', name: 'Desbravadores', sortOrder: 5 },
  { code: 'aventureiros', name: 'Aventureiros', sortOrder: 6 },
  { code: 'escola-sabatina', name: 'Escola Sabatina', sortOrder: 7 },
  { code: 'ministerio-pessoal', name: 'Ministério Pessoal', sortOrder: 8 },
  { code: 'mulher', name: 'Mulher', sortOrder: 9 },
  { code: 'familia', name: 'Família', sortOrder: 10 },
  { code: 'comunicacao', name: 'Comunicação', sortOrder: 11 },
  { code: 'saude', name: 'Saúde', sortOrder: 12 },
  { code: 'anciaos', name: 'Anciãos', sortOrder: 13 },
  { code: 'diaconato', name: 'Diaconato', sortOrder: 14 },
  { code: 'tesouraria', name: 'Tesouraria', sortOrder: 15 },
  { code: 'outro', name: 'Outro', sortOrder: 16 },
] as const;

export async function seedReferenceCatalog(client: PrismaClient = prisma) {
  const pillarMap = new Map<string, string>();

  for (const pillar of OFFICIAL_PILLARS) {
    const saved = await client.pillar.upsert({
      where: { code: pillar.code },
      update: {
        name: pillar.name,
        sortOrder: pillar.sortOrder,
        colorLight: pillar.colorLight,
        colorDark: pillar.colorDark,
      },
      create: pillar,
    });
    pillarMap.set(pillar.code, saved.id);
  }

  for (const item of OFFICIAL_INDICATORS) {
    const pillarId = pillarMap.get(item.pillarCode);
    if (!pillarId) {
      throw new Error(`Indicador pai não encontrado: ${item.pillarCode}`);
    }

    await client.indicator.upsert({
      where: { code: item.code },
      update: {
        pillarId,
        name: item.name,
        sortOrder: item.sortOrder,
        measurementType: item.measurementType,
        numberMode: item.numberMode ?? null,
        isSystemDefault: true,
      },
      create: {
        pillarId,
        code: item.code,
        name: item.name,
        sortOrder: item.sortOrder,
        measurementType: item.measurementType,
        numberMode: item.numberMode ?? null,
        isSystemDefault: true,
      },
    });
  }

  for (const area of OFFICIAL_MINISTRY_AREAS) {
    await client.ministryArea.upsert({
      where: { code: area.code },
      update: {
        name: area.name,
        sortOrder: area.sortOrder,
        isSystemDefault: true,
      },
      create: {
        code: area.code,
        name: area.name,
        sortOrder: area.sortOrder,
        isSystemDefault: true,
      },
    });
  }
}

async function main() {
  await seedReferenceCatalog(prisma);
  console.log('Carga inicial concluída: 6 indicadores, 27 itens e 16 áreas/ministérios.');
}

const isDirectExecution =
  process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js');

if (isDirectExecution) {
  main()
    .catch((err) => {
      console.error('Erro na carga inicial:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
