import fs from 'fs';
import path from 'path';
import { sql, initNeonDatabase, saveNeonElection, saveNeonCandidate, saveNeonParties } from '../src/db/neon.js';
import { INITIAL_PARTIES } from '../src/data/partiesData.js';

async function restoreFederalElection() {
  console.log('=== INICIANDO RESTAURAÇÃO DAS ELEIÇÕES GERAIS DE BROOKASIL 2026 ===');

  const federalElection = {
    id: "elec_2026",
    title: "Eleições Gerais de Brookasil 2026",
    type: "Federal",
    status: "open",
    applicationStart: "2026-08-01T00:00:00.000Z",
    applicationEnd: "2026-10-15T23:59:59.000Z",
    electionDate: "2026-10-25T08:00:00.000Z",
    vagas: {
      Presidente: 8,
      Governador: 8,
      Senador: 16,
      "Deputado Federal": 16,
      "Deputado Estadual": 16
    },
    updatedAt: new Date().toISOString()
  };

  // 1. Salva data/election.json
  fs.writeFileSync('data/election.json', JSON.stringify(federalElection, null, 2), 'utf8');
  console.log('[OK] data/election.json atualizado para Eleições Gerais (Federal).');

  // 2. Base de candidatos
  const oldCands = fs.existsSync('data/old_candidates.json') 
    ? JSON.parse(fs.readFileSync('data/old_candidates.json', 'utf8')) 
    : {};

  const initialFederalCands = [
    {
      id: "cand-fed-001",
      protocol: "BRK-2026-948201",
      fullName: "Arthur Mendonça Silveira",
      ballotName: "Arthur Silveira",
      photo: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80",
      state: "Brookhaven",
      stateId: "brookhaven",
      city: "ALL",
      cityId: "ALL",
      office: "Governador",
      partyId: "p1",
      partyAcronym: "PL",
      partyName: "Partido Liberal",
      partyNumber: 22,
      partyColor: "#1E3A8A",
      partyGroup: "Direita",
      number: "22",
      viceName: "Cláudio Castro",
      proposalsText: "1. Modernização do sistema de transporte público metropolitano.\n2. Programa de incentivo à indústria tecnológica em Brookhaven.\n3. Fortalecimento da segurança pública integrada e policiamento inteligente.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-002",
      protocol: "BRK-2026-312948",
      fullName: "Helena Duarte Fontes",
      ballotName: "Helena Fontes",
      photo: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80",
      state: "Brookhaven",
      stateId: "brookhaven",
      city: "ALL",
      cityId: "ALL",
      office: "Senador",
      partyId: "p29",
      partyAcronym: "PT",
      partyName: "Partido dos Trabalhadores",
      partyNumber: 13,
      partyColor: "#DC2626",
      partyGroup: "Esquerda",
      number: "131",
      proposalsText: "1. Expansão dos investimentos federais na educação pública de tempo integral.\n2. Reforma tributária solidária e fomento à economia cooperativa.\n3. Plano emergencial de sustentabilidade hídrica e ambiental para Brookhaven.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-003",
      protocol: "BRK-2026-784019",
      fullName: "Marcos Vinícius de Alencar",
      ballotName: "Marcos Alencar",
      photo: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80",
      state: "Novacore",
      stateId: "novacore",
      city: "ALL",
      cityId: "ALL",
      office: "Deputado Federal",
      partyId: "p20",
      partyAcronym: "UNIÃO",
      partyName: "União Brookasil",
      partyNumber: 44,
      partyColor: "#2563EB",
      partyGroup: "Centro",
      number: "4450",
      proposalsText: "1. Desregulamentação e incentivo ao ecossistema de startups no Congresso Nacional.\n2. Conectividade 5G em 100% das escolas públicas de Novacore.\n3. Transparência algorítmica e controle social dos gastos governamentais.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-004",
      protocol: "BRK-2026-551902",
      fullName: "Beatriz Vasconcelos Ramos",
      ballotName: "Bia Vasconcelos",
      photo: "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=400&q=80",
      state: "Fortemega",
      stateId: "fortemega",
      city: "ALL",
      cityId: "ALL",
      office: "Governador",
      partyId: "p4",
      partyAcronym: "NOVO",
      partyName: "Partido Novo",
      partyNumber: 30,
      partyColor: "#EA580C",
      partyGroup: "Direita",
      number: "30",
      viceName: "Tiago Mitraud",
      proposalsText: "1. Corte de despesas públicas desnecessárias e enxugamento da máquina pública.\n2. Descentralização orçamentária para as cidades polo do interior de Fortemega.\n3. Parcerias público-privadas de excelência em infraestrutura e logística.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-005",
      protocol: "BRK-2026-102947",
      fullName: "Carlos Eduardo Nogueira",
      ballotName: "Delegado Nogueira",
      photo: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=400&q=80",
      state: "Florêmix",
      stateId: "floremix",
      city: "ALL",
      cityId: "ALL",
      office: "Deputado Estadual",
      partyId: "p3",
      partyAcronym: "REP",
      partyName: "Republicanos",
      partyNumber: 10,
      partyColor: "#0D9488",
      partyGroup: "Direita",
      number: "10123",
      proposalsText: "1. Modernização do parque tecnológico das forças policiais de Florêmix.\n2. Criação do programa Patrulha Rural Integrada para o agronegócio familiar.\n3. Endurecimento das regras de segurança e fiscalização penal no estado.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-006",
      protocol: "BRK-2026-443311",
      fullName: "Kim Kataguiri Ribeiro",
      ballotName: "Kim Kataguiri",
      photo: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80",
      state: "Fortemega",
      stateId: "fortemega",
      city: "ALL",
      cityId: "ALL",
      office: "Deputado Federal",
      partyId: "p20",
      partyAcronym: "UNIÃO",
      partyName: "União Brookasil",
      partyNumber: 44,
      partyColor: "#2563EB",
      partyGroup: "Direita",
      number: "4433",
      proposalsText: "1. Fim dos privilégios para o alto escalão público e desburocratização.\n2. Defesa da liberdade de expressão e simplificação de tributos.\n3. Estímulo à inovação e reforma do ensino técnico profissionalizante.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-007",
      protocol: "BRK-2026-400022",
      fullName: "Tabata Amaral de Pontes",
      ballotName: "Tabata Amaral",
      photo: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=400&q=80",
      state: "Brookhaven",
      stateId: "brookhaven",
      city: "ALL",
      cityId: "ALL",
      office: "Deputado Federal",
      partyId: "p40",
      partyAcronym: "PSB",
      partyName: "Partido Socialista Brookasileiro",
      partyNumber: 40,
      partyColor: "#EF4444",
      partyGroup: "Centro",
      number: "4000",
      proposalsText: "1. Política nacional de valorização salarial do professorado.\n2. Conectividade gratuita para estudantes de baixa renda.\n3. Transparência na distribuição de emendas parlamentares.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-008",
      protocol: "BRK-2026-222233",
      fullName: "Nikolas Ferreira de Oliveira",
      ballotName: "Nikolas Ferreira",
      photo: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=400&q=80",
      state: "Brookhaven",
      stateId: "brookhaven",
      city: "ALL",
      cityId: "ALL",
      office: "Deputado Federal",
      partyId: "p1",
      partyAcronym: "PL",
      partyName: "Partido Liberal",
      partyNumber: 22,
      partyColor: "#1E3A8A",
      partyGroup: "Direita",
      number: "2222",
      proposalsText: "1. Proteção integral aos valores familiares e combate à doutrinação ideológica.\n2. Redução do tamanho do Estado e desoneração total de impostos para pequenos empresários.\n3. Rigor nas punições para crimes violentos e corrupção.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-009",
      protocol: "BRK-2026-500144",
      fullName: "Guilherme Castro Boulos",
      ballotName: "Guilherme Boulos",
      photo: "https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=400&q=80",
      state: "Florêmix",
      stateId: "floremix",
      city: "ALL",
      cityId: "ALL",
      office: "Deputado Federal",
      partyId: "p31",
      partyAcronym: "PSOL",
      partyName: "Partido Socialismo e Liberdade",
      partyNumber: 50,
      partyColor: "#E11D48",
      partyGroup: "Esquerda",
      number: "5001",
      proposalsText: "1. Programa habitacional popular e combate à especulação imobiliária.\n2. Fortalecimento do SUS com zeramento de filas para consultas especializadas.\n3. Tributação das grandes fortunas para financiar a previdência social.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-010",
      protocol: "BRK-2026-222001",
      fullName: "Marcos César Pontes",
      ballotName: "Marcos Pontes",
      photo: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=400&q=80",
      state: "Novacore",
      stateId: "novacore",
      city: "ALL",
      cityId: "ALL",
      office: "Senador",
      partyId: "p1",
      partyAcronym: "PL",
      partyName: "Partido Liberal",
      partyNumber: 22,
      partyColor: "#1E3A8A",
      partyGroup: "Direita",
      number: "222",
      proposalsText: "1. Investimento estratégico em ciência espacial, robótica e inteligência artificial.\n2. Atração de indústrias aeroespaciais e incentivos fiscais para centros de pesquisa em Novacore.\n3. Apoio parlamentar rigoroso à estabilidade fiscal e reformas econômicas estruturantes.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-011",
      protocol: "BRK-2026-111002",
      fullName: "Teresa Cristina Corrêa da Costa",
      ballotName: "Teresa Cristina",
      photo: "https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?auto=format&fit=crop&w=400&q=80",
      state: "Fortemega",
      stateId: "fortemega",
      city: "ALL",
      cityId: "ALL",
      office: "Senador",
      partyId: "p2",
      partyAcronym: "PP",
      partyName: "Progressistas",
      partyNumber: 11,
      partyColor: "#0284C7",
      partyGroup: "Direita",
      number: "111",
      proposalsText: "1. Fortalecimento das cadeias produtivas do agronegócio sustentável e modernização de ferrovias.\n2. Defesa da segurança jurídica da propriedade privada e fomento à irrigação no campo.\n3. Fortalecimento da representatividade dos estados produtores no Senado Federal.",
      status: "deferida",
      electionId: "elec_2026"
    },
    {
      id: "cand-fed-012",
      protocol: "BRK-2026-222003",
      fullName: "Romário de Souza Faria",
      ballotName: "Romário",
      photo: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=400&q=80",
      state: "Florêmix",
      stateId: "floremix",
      city: "ALL",
      cityId: "ALL",
      office: "Senador",
      partyId: "p1",
      partyAcronym: "PL",
      partyName: "Partido Liberal",
      partyNumber: 22,
      partyColor: "#1E3A8A",
      partyGroup: "Direita",
      number: "223",
      proposalsText: "1. Fomento permanente ao esporte nas comunidades como instrumento de inclusão e saúde.\n2. Garantia de recursos orçamentários para pessoas com deficiência e doenças raras.\n3. Apoio aos hospitais e unidades de atendimento de alta complexidade em Florêmix.",
      status: "deferida",
      electionId: "elec_2026"
    }
  ];

  const presidentialBallots = new Set([
    "RAYAN KUSTER", "LUIZ MIGUEL", "POPÓ CARDOSO", "JOSÉ ISAC",
    "RENAN SANTOS", "CACHORRÃO S.", "BART G.", "THEILLO MAGALHÃES"
  ]);

  const senatorBallots = {
    "RONALDO JEREISSATI.": { office: "Senador", number: "120" },
    "PEDRO EDUARDO": { office: "Senador", number: "400" },
    "NOAH K": { office: "Senador", number: "150" },
    "ELISE KUSTER": { office: "Senador", number: "755" }
  };

  const federalDeputyBallots = {
    "HENRIQUE CANDIDATO": { office: "Deputado Federal", number: "1414" },
    "MICHEL CONRADO AYPERI": { office: "Deputado Federal", number: "1515" }
  };

  const finalCandidacies = [];

  // Insere os candidatos federais essenciais primeiro
  initialFederalCands.forEach(c => finalCandidacies.push(c));

  // Processa e mapeia os candidatos do old_candidates.json preservando fotos, propostas e vídeos
  Object.entries(oldCands).forEach(([id, c]) => {
    const ballot = (c.ballotName || "").trim().toUpperCase();
    let office = "Governador";
    let number = String(c.number || "");

    if (senatorBallots[c.ballotName] || senatorBallots[ballot]) {
      const override = senatorBallots[c.ballotName] || senatorBallots[ballot];
      office = override.office;
      number = override.number;
    } else if (federalDeputyBallots[c.ballotName] || federalDeputyBallots[ballot]) {
      const override = federalDeputyBallots[c.ballotName] || federalDeputyBallots[ballot];
      office = override.office;
      number = override.number;
    } else if (presidentialBallots.has(ballot) || presidentialBallots.has(c.ballotName)) {
      office = "Presidente";
    } else if (number.length === 5) {
      office = "Deputado Estadual";
    } else if (number.length === 4) {
      office = "Deputado Federal";
    } else if (number.length === 3) {
      office = "Senador";
    } else {
      office = "Governador";
    }

    const stateClean = (c.state || c.stateId || "Brookhaven").charAt(0).toUpperCase() + (c.state || c.stateId || "Brookhaven").slice(1).toLowerCase();

    const normalized = {
      ...c,
      id: String(c.id || id),
      protocol: c.protocol || `BRK-2026-${Math.floor(100000 + Math.random() * 900000)}`,
      fullName: c.fullName || c.fullname || c.ballotName,
      ballotName: c.ballotName || c.ballotname,
      number: number,
      office: office,
      position: office,
      state: stateClean,
      stateId: stateClean.toLowerCase(),
      city: "ALL",
      cityId: "ALL",
      partyId: c.partyId || c.partyid || "p1",
      partyAcronym: c.partyAcronym || c.partyacronym || "PNTB",
      partyName: c.partyName || c.partyname || "",
      partyNumber: Number(c.partyNumber || c.partynumber || 0),
      partyColor: c.partyColor || c.partycolor || "#1e3a8a",
      partyGroup: c.partyGroup || c.partygroup || "Centro",
      photo: c.photo || "",
      proposalPdf: c.proposalPdf || c.proposalpdf || null,
      hasProposalPdf: !!(c.proposalPdf || c.proposalpdf),
      proposalsText: c.proposalsText || c.proposals || c.biography || "",
      proposals: c.proposalsText || c.proposals || c.biography || "",
      tiktok: c.tiktok || "",
      viceName: c.viceName || c.vicename || (office === "Presidente" || office === "Governador" ? (c.viceName || "Vice a definir") : null),
      status: (c.status || "deferida").toLowerCase(),
      electionId: "elec_2026",
      electionTitle: "Eleições Gerais de Brookasil 2026"
    };

    finalCandidacies.push(normalized);
  });

  console.log(`[Candidaturas] ${finalCandidacies.length} candidaturas federais montadas com sucesso.`);

  // 3. Salva em data/database.json
  const databasePayload = {
    parties: INITIAL_PARTIES,
    candidacies: finalCandidacies
  };
  fs.writeFileSync('data/database.json', JSON.stringify(databasePayload, null, 2), 'utf8');
  console.log('[OK] data/database.json atualizado.');

  // 4. Salva em public/seed_database.json e seed_data.js
  const seedCandidatesObj = {};
  finalCandidacies.forEach(c => {
    seedCandidatesObj[c.id] = c;
  });

  const seedPayload = {
    candidates: seedCandidatesObj,
    elections: { elec_2026: federalElection },
    parties: INITIAL_PARTIES,
    settings: { officialElectionId: "elec_2026", systemStatus: "ONLINE" }
  };

  fs.writeFileSync('public/seed_database.json', JSON.stringify(seedPayload, null, 2), 'utf8');
  fs.writeFileSync('seed_data.js', `window.INITIAL_SEED_DATABASE = ${JSON.stringify(seedPayload)};\n`, 'utf8');
  console.log('[OK] seed_data.js e public/seed_database.json atualizados.');

  // 5. Sincroniza tudo com o Neon PostgreSQL
  console.log('[Neon PostgreSQL] Inicializando e sincronizando com o banco em nuvem...');
  await initNeonDatabase();
  await saveNeonElection(federalElection);
  await saveNeonParties(INITIAL_PARTIES);

  // Limpa tabela de candidaturas antigas no Neon e reinsere as candidaturas federais
  if (sql) {
    try {
      await sql`TRUNCATE TABLE candidates;`;
      console.log('[Neon PostgreSQL] Tabela candidates truncada para reimplantação limpa do pleito federal.');
      
      let count = 0;
      for (const cand of finalCandidacies) {
        await saveNeonCandidate(cand);
        count++;
      }
      console.log(`[Neon PostgreSQL] ${count} candidaturas federais inseridas com sucesso no Neon!`);
    } catch (dbErr) {
      console.error('[Neon PostgreSQL] Erro sincronizando candidaturas no Neon:', dbErr);
    }
  }

  console.log('=== RESTAURAÇÃO DAS ELEIÇÕES GERAIS CONCLUÍDA COM SUCESSO! ===');
}

restoreFederalElection().catch(console.error);
