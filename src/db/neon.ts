import { neon } from '@neondatabase/serverless';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

// Load environment variables from .env.local and .env
dotenv.config({ path: '.env.local' });
dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
const DATABASE_URL_UNPOOLED = process.env.DATABASE_URL_UNPOOLED || DATABASE_URL;

if (!DATABASE_URL) {
  console.warn('[Neon DB] AVISO: DATABASE_URL não definida nas variáveis de ambiente.');
}

// Conexão com pooling (PgBouncer) para requisições concorrentes e rotas normais
export const sql = DATABASE_URL ? neon(DATABASE_URL) : null as any;

// Conexão direta sem pooler para DDL, migrações e inicialização de tabelas (Neon best practice)
export const sqlDirect = DATABASE_URL_UNPOOLED ? neon(DATABASE_URL_UNPOOLED) : sql;

/**
 * Inicializa as tabelas do PostgreSQL no Neon se ainda não existirem.
 * Utiliza conexão direta sem pooler para execução segura de DDL e índices.
 */
export async function initNeonDatabase() {
  const ddl = sqlDirect || sql;
  if (!ddl) {
    console.error('[Neon DB] Não foi possível inicializar: DATABASE_URL ausente.');
    return false;
  }

  try {
    console.log('[Neon DB] Conectando e verificando schema no Neon PostgreSQL...');

    // 1. Tabela de Candidaturas
    await ddl`
      CREATE TABLE IF NOT EXISTS candidates (
        id VARCHAR PRIMARY KEY,
        protocol VARCHAR,
        fullname VARCHAR,
        ballotname VARCHAR,
        number VARCHAR,
        office VARCHAR,
        partyid VARCHAR,
        partyacronym VARCHAR,
        partyname VARCHAR,
        partynumber INT,
        partycolor VARCHAR,
        partygroup VARCHAR,
        state VARCHAR,
        city VARCHAR,
        status VARCHAR DEFAULT 'pendente',
        photo TEXT,
        proposalpdf TEXT,
        proposals TEXT,
        tiktok VARCHAR,
        vicename VARCHAR,
        election_id VARCHAR DEFAULT 'elec_2026',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        raw_data JSONB
      );
    `;

    // 2. Tabela de Configuração da Eleição
    await ddl`
      CREATE TABLE IF NOT EXISTS election_config (
        id VARCHAR PRIMARY KEY,
        title VARCHAR,
        type VARCHAR,
        status VARCHAR,
        application_start VARCHAR,
        application_end VARCHAR,
        election_date VARCHAR,
        vagas JSONB,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `;

    // 3. Tabela de Legendas Partidárias
    await ddl`
      CREATE TABLE IF NOT EXISTS parties (
        id VARCHAR PRIMARY KEY,
        number INT,
        acronym VARCHAR,
        name VARCHAR,
        color VARCHAR,
        group_name VARCHAR,
        president VARCHAR,
        logo TEXT,
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        raw_data JSONB
      );
    `;

    // 4. Tabela de Logs de Auditoria
    await ddl`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        action VARCHAR,
        details JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `;

    // Criação de índices para consultas ultra rápidas
    await ddl`CREATE INDEX IF NOT EXISTS idx_candidates_office ON candidates(office);`;
    await ddl`CREATE INDEX IF NOT EXISTS idx_candidates_state ON candidates(state);`;
    await ddl`CREATE INDEX IF NOT EXISTS idx_candidates_city ON candidates(city);`;
    await ddl`CREATE INDEX IF NOT EXISTS idx_candidates_status ON candidates(status);`;
    await ddl`CREATE INDEX IF NOT EXISTS idx_candidates_election ON candidates(election_id);`;

    console.log('[Neon DB] Tabelas e índices verificados/criados com sucesso no Neon PostgreSQL!');

    // 5. Seed inicial se o banco estiver vazio
    await seedNeonIfEmpty();

    return true;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao inicializar tabelas no Neon:', err);
    return false;
  }
}

/**
 * Se o banco Neon estiver vazio, migra automaticamente os dados existentes
 * de data/database.json e data/election.json para o Neon PostgreSQL.
 */
async function seedNeonIfEmpty() {
  if (!sql) return;

  try {
    const existingCands = await sql`SELECT COUNT(*)::int as count FROM candidates WHERE id NOT LIKE '__SYSTEM_%'`;
    const count = existingCands[0]?.count || 0;

    if (count > 0) {
      console.log(`[Neon DB] Banco Neon já possui ${count} candidaturas ativas.`);
      return;
    }

    console.log('[Neon DB] Banco Neon vazio. Iniciando migração dos dados locais para o Neon PostgreSQL...');

    const DATA_DIR = path.join(process.cwd(), 'data');
    const DB_FILE = path.join(DATA_DIR, 'database.json');
    const ELECTION_FILE = path.join(DATA_DIR, 'election.json');

    // 1. Migra Eleição
    if (fs.existsSync(ELECTION_FILE)) {
      try {
        const elec = JSON.parse(fs.readFileSync(ELECTION_FILE, 'utf-8'));
        if (elec && elec.id) {
          await sql`
            INSERT INTO election_config (id, title, type, status, application_start, application_end, election_date, vagas, updated_at)
            VALUES (
              ${elec.id || 'elec_2026'},
              ${elec.title || 'Eleições Gerais de Brookasil 2026'},
              ${elec.type || 'Federal'},
              ${elec.status || 'open'},
              ${elec.applicationStart || ''},
              ${elec.applicationEnd || ''},
              ${elec.electionDate || ''},
              ${JSON.stringify(elec.vagas || {})},
              NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
              title = EXCLUDED.title,
              type = EXCLUDED.type,
              status = EXCLUDED.status,
              application_start = EXCLUDED.application_start,
              application_end = EXCLUDED.application_end,
              election_date = EXCLUDED.election_date,
              vagas = EXCLUDED.vagas,
              updated_at = NOW();
          `;
          console.log('[Neon DB] Configuração eleitoral migrada para o Neon com sucesso.');
        }
      } catch (err) {
        console.warn('[Neon DB] Erro lendo election.json para seed:', err);
      }
    }

    // 2. Migra Partidos e Candidaturas
    if (fs.existsSync(DB_FILE)) {
      try {
        const dbData = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
        const parties = dbData.parties || [];
        const candidacies = dbData.candidacies || [];

        // Insere Partidos
        for (const p of parties) {
          if (!p.id) continue;
          await sql`
            INSERT INTO parties (id, number, acronym, name, color, group_name, president, logo, active, raw_data)
            VALUES (
              ${String(p.id)},
              ${Number(p.number || 0)},
              ${p.acronym || ''},
              ${p.name || ''},
              ${p.color || '#1e3a8a'},
              ${p.group || p.group_name || 'Centro'},
              ${p.president || ''},
              ${p.logo || ''},
              ${p.active !== false},
              ${JSON.stringify(p)}
            )
            ON CONFLICT (id) DO NOTHING;
          `;
        }
        console.log(`[Neon DB] ${parties.length} partidos migrados para o Neon PostgreSQL.`);

        // Insere Candidaturas
        let insertedCands = 0;
        for (const c of candidacies) {
          if (!c.id || String(c.id).startsWith('__SYSTEM_') || String(c.office || '').includes('SISTEMA')) continue;

          await sql`
            INSERT INTO candidates (
              id, protocol, fullname, ballotname, number, office,
              partyid, partyacronym, partyname, partynumber, partycolor, partygroup,
              state, city, status, photo, proposalpdf, proposals, tiktok, vicename,
              election_id, raw_data
            )
            VALUES (
              ${String(c.id)},
              ${c.protocol || ''},
              ${c.fullName || c.fullname || ''},
              ${c.ballotName || c.ballotname || ''},
              ${String(c.number || '')},
              ${c.office || c.position || ''},
              ${String(c.partyId || c.party?.id || '')},
              ${c.partyAcronym || c.party?.acronym || ''},
              ${c.partyName || c.party?.name || ''},
              ${Number(c.partyNumber || c.party?.number || 0)},
              ${c.partyColor || c.party?.color || '#1e3a8a'},
              ${c.partyGroup || c.party?.group || 'Centro'},
              ${c.state || c.stateId || ''},
              ${c.city || c.cityId || ''},
              ${c.status || 'deferida'},
              ${c.photo || ''},
              ${c.proposalPdf || ''},
              ${c.proposalsText || c.proposals || c.biography || ''},
              ${c.tiktok || ''},
              ${c.viceName || c.vicename || ''},
              ${c.electionId || 'elec_2026'},
              ${JSON.stringify(c)}
            )
            ON CONFLICT (id) DO NOTHING;
          `;
          insertedCands++;
        }
        console.log(`[Neon DB] ${insertedCands} candidaturas migradas com sucesso para o Neon PostgreSQL!`);
      } catch (err) {
        console.warn('[Neon DB] Erro migrando database.json para o Neon:', err);
      }
    }
  } catch (err) {
    console.warn('[Neon DB] Aviso ao checar seed do Neon:', err);
  }
}

/**
 * Operações de Candidatura no Neon PostgreSQL
 */
export async function getNeonCandidates(): Promise<any[]> {
  if (!sql) return [];
  try {
    const rows = await sql`
      SELECT 
        id, protocol, fullname as "fullName", ballotname as "ballotName",
        number, office, partyid as "partyId", partyacronym as "partyAcronym",
        partyname as "partyName", partynumber as "partyNumber",
        partycolor as "partyColor", partygroup as "partyGroup",
        state, city, status, photo, tiktok, vicename as "viceName",
        election_id as "electionId", proposals as "proposalsText",
        CASE WHEN proposalpdf IS NOT NULL AND LENGTH(proposalpdf) > 50 THEN true ELSE false END as "hasProposalPdf",
        created_at as "createdAt", updated_at as "updatedAt",
        raw_data as "rawData"
      FROM candidates
      WHERE id NOT LIKE '__SYSTEM_%' AND office NOT LIKE '%SISTEMA%'
      ORDER BY created_at DESC;
    `;

    return rows.map((r: any) => ({
      id: String(r.id),
      protocol: r.protocol,
      fullName: r.fullName,
      ballotName: r.ballotName,
      number: r.number,
      office: r.office,
      position: r.office,
      partyId: r.partyId,
      partyAcronym: r.partyAcronym,
      partyName: r.partyName,
      partyNumber: r.partyNumber,
      partyColor: r.partyColor,
      partyGroup: r.partyGroup,
      party: {
        id: r.partyId,
        name: r.partyName,
        acronym: r.partyAcronym,
        number: r.partyNumber,
        color: r.partyColor,
        group: r.partyGroup
      },
      state: r.state,
      stateId: (r.state || '').toLowerCase(),
      city: r.city,
      cityId: (r.city || '').toLowerCase(),
      status: r.status,
      photo: r.photo,
      tiktok: r.tiktok,
      viceName: r.viceName,
      electionId: r.electionId,
      proposalsText: r.proposalsText || '',
      proposals: r.proposalsText || '',
      hasProposalPdf: r.hasProposalPdf,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      history: r.rawData?.history || [{
        status: r.status,
        date: r.createdAt,
        note: `Registro gravado no Neon PostgreSQL (Status: ${r.status})`
      }]
    }));
  } catch (err: any) {
    console.error('[Neon DB] Erro ao buscar candidatos:', err?.message || err);
    return [];
  }
}

export async function getNeonCandidatePdf(id: string): Promise<string | null> {
  if (!sql) return null;
  try {
    const rows = await sql`
      SELECT proposalpdf FROM candidates
      WHERE id = ${id} OR protocol = ${id}
      LIMIT 1;
    `;
    return rows[0]?.proposalpdf || null;
  } catch (err) {
    console.error('[Neon DB] Erro ao buscar PDF:', err);
    return null;
  }
}

export async function saveNeonCandidate(c: any): Promise<boolean> {
  if (!sql) return false;
  try {
    const candId = String(c.id);
    const protocol = c.protocol || `PROT-${Date.now().toString().slice(-6)}`;
    const fullName = c.fullName || c.fullname || '';
    const ballotName = c.ballotName || c.ballotname || '';
    const num = String(c.number || '');
    const office = c.office || c.position || '';
    const partyId = String(c.partyId || c.party?.id || '');
    const partyAcronym = c.partyAcronym || c.party?.acronym || '';
    const partyName = c.partyName || c.party?.name || '';
    const partyNumber = Number(c.partyNumber || c.party?.number || 0);
    const partyColor = c.partyColor || c.party?.color || '#1e3a8a';
    const partyGroup = c.partyGroup || c.party?.group || 'Centro';
    const state = c.state || c.stateId || 'Brookhaven';
    const city = c.city || c.cityId || 'ALL';
    const status = c.status || 'pendente';
    const photo = c.photo || '';
    const proposalPdf = c.proposalPdf || '';
    const proposals = c.proposalsText || c.proposals || c.biography || '';
    const tiktok = c.tiktok || '';
    const viceName = c.viceName || c.vicename || '';
    const electionId = c.electionId || 'elec_2026';

    await sql`
      INSERT INTO candidates (
        id, protocol, fullname, ballotname, number, office,
        partyid, partyacronym, partyname, partynumber, partycolor, partygroup,
        state, city, status, photo, proposalpdf, proposals, tiktok, vicename,
        election_id, updated_at, raw_data
      )
      VALUES (
        ${candId}, ${protocol}, ${fullName}, ${ballotName}, ${num}, ${office},
        ${partyId}, ${partyAcronym}, ${partyName}, ${partyNumber}, ${partyColor}, ${partyGroup},
        ${state}, ${city}, ${status}, ${photo}, ${proposalPdf}, ${proposals}, ${tiktok}, ${viceName},
        ${electionId}, NOW(), ${JSON.stringify(c)}
      )
      ON CONFLICT (id) DO UPDATE SET
        protocol = EXCLUDED.protocol,
        fullname = EXCLUDED.fullname,
        ballotname = EXCLUDED.ballotname,
        number = EXCLUDED.number,
        office = EXCLUDED.office,
        partyid = EXCLUDED.partyid,
        partyacronym = EXCLUDED.partyacronym,
        partyname = EXCLUDED.partyname,
        partynumber = EXCLUDED.partynumber,
        partycolor = EXCLUDED.partycolor,
        partygroup = EXCLUDED.partygroup,
        state = EXCLUDED.state,
        city = EXCLUDED.city,
        status = EXCLUDED.status,
        photo = CASE WHEN EXCLUDED.photo <> '' THEN EXCLUDED.photo ELSE candidates.photo END,
        proposalpdf = CASE WHEN EXCLUDED.proposalpdf <> '' THEN EXCLUDED.proposalpdf ELSE candidates.proposalpdf END,
        proposals = EXCLUDED.proposals,
        tiktok = EXCLUDED.tiktok,
        vicename = EXCLUDED.vicename,
        election_id = EXCLUDED.election_id,
        updated_at = NOW(),
        raw_data = EXCLUDED.raw_data;
    `;
    console.log(`[Neon DB] Candidatura ${ballotName} (${candId}) salva no Neon PostgreSQL.`);
    return true;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao salvar candidato no Neon:', err?.message || err);
    return false;
  }
}

export async function updateNeonCandidateStatus(id: string, status: string, reason?: string, reviewer?: string): Promise<boolean> {
  if (!sql) return false;
  try {
    await sql`
      UPDATE candidates
      SET 
        status = ${status},
        updated_at = NOW()
      WHERE id = ${id} OR protocol = ${id};
    `;
    console.log(`[Neon DB] Status da candidatura ${id} atualizado para ${status} no Neon.`);
    return true;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao atualizar status no Neon:', err?.message || err);
    return false;
  }
}

export async function deleteNeonCandidate(id: string): Promise<boolean> {
  if (!sql) return false;
  try {
    await sql`DELETE FROM candidates WHERE id = ${id};`;
    console.log(`[Neon DB] Candidatura ${id} excluída do Neon PostgreSQL.`);
    return true;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao excluir candidato do Neon:', err?.message || err);
    return false;
  }
}

export async function purgeNeonCandidates(): Promise<number> {
  if (!sql) return 0;
  try {
    const res = await sql`DELETE FROM candidates WHERE id NOT LIKE '__SYSTEM_%' AND office NOT LIKE '%SISTEMA%';`;
    console.log('[Neon DB] Candidaturas anteriores purgadas no Neon PostgreSQL.');
    return (res as any)?.count || 0;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao purgar candidaturas no Neon:', err?.message || err);
    return 0;
  }
}

/**
 * Operações de Eleição no Neon PostgreSQL
 */
export async function getNeonElection(): Promise<any | null> {
  if (!sql) return null;
  try {
    const rows = await sql`SELECT * FROM election_config WHERE id = 'elec_2026' LIMIT 1;`;
    if (rows.length > 0) {
      const r = rows[0];
      return {
        id: r.id,
        title: r.title,
        type: r.type,
        status: r.status,
        applicationStart: r.application_start,
        applicationEnd: r.application_end,
        electionDate: r.election_date,
        vagas: typeof r.vagas === 'string' ? JSON.parse(r.vagas) : (r.vagas || {}),
        updatedAt: r.updated_at
      };
    }
    return null;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao buscar eleição no Neon:', err?.message || err);
    return null;
  }
}

export async function saveNeonElection(elec: any): Promise<boolean> {
  if (!sql) return false;
  try {
    await sql`
      INSERT INTO election_config (id, title, type, status, application_start, application_end, election_date, vagas, updated_at)
      VALUES (
        ${elec.id || 'elec_2026'},
        ${elec.title || 'Eleições Gerais de Brookasil 2026'},
        ${elec.type || 'Federal'},
        ${elec.status || 'open'},
        ${elec.applicationStart || ''},
        ${elec.applicationEnd || ''},
        ${elec.electionDate || ''},
        ${JSON.stringify(elec.vagas || {})},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        type = EXCLUDED.type,
        status = EXCLUDED.status,
        application_start = EXCLUDED.application_start,
        application_end = EXCLUDED.application_end,
        election_date = EXCLUDED.election_date,
        vagas = EXCLUDED.vagas,
        updated_at = NOW();
    `;
    console.log('[Neon DB] Configuração de eleição salva no Neon PostgreSQL.');
    return true;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao salvar eleição no Neon:', err?.message || err);
    return false;
  }
}

/**
 * Operações de Partidos no Neon PostgreSQL
 */
export async function getNeonParties(): Promise<any[]> {
  if (!sql) return [];
  try {
    const rows = await sql`SELECT * FROM parties WHERE active = true ORDER BY number ASC;`;
    return rows.map((r: any) => ({
      id: r.id,
      number: r.number,
      acronym: r.acronym,
      name: r.name,
      color: r.color,
      group: r.group_name,
      president: r.president,
      logo: r.logo,
      active: r.active
    }));
  } catch (err: any) {
    console.error('[Neon DB] Erro ao buscar partidos no Neon:', err?.message || err);
    return [];
  }
}

export async function saveNeonParties(parties: any[]): Promise<boolean> {
  if (!sql) return false;
  try {
    for (const p of parties) {
      if (!p.id) continue;
      await sql`
        INSERT INTO parties (id, number, acronym, name, color, group_name, president, logo, active, raw_data)
        VALUES (
          ${String(p.id)},
          ${Number(p.number || 0)},
          ${p.acronym || ''},
          ${p.name || ''},
          ${p.color || '#1e3a8a'},
          ${p.group || p.group_name || 'Centro'},
          ${p.president || ''},
          ${p.logo || ''},
          ${p.active !== false},
          ${JSON.stringify(p)}
        )
        ON CONFLICT (id) DO UPDATE SET
          number = EXCLUDED.number,
          acronym = EXCLUDED.acronym,
          name = EXCLUDED.name,
          color = EXCLUDED.color,
          group_name = EXCLUDED.group_name,
          president = EXCLUDED.president,
          logo = EXCLUDED.logo,
          active = EXCLUDED.active,
          raw_data = EXCLUDED.raw_data;
      `;
    }
    console.log(`[Neon DB] ${parties.length} partidos salvos/atualizados no Neon PostgreSQL.`);
    return true;
  } catch (err: any) {
    console.error('[Neon DB] Erro ao salvar partidos no Neon:', err?.message || err);
    return false;
  }
}

/**
 * Health check & Diagnóstico
 */
export async function testNeonHealth() {
  if (!sql) {
    return { ok: false, error: 'DATABASE_URL ausente' };
  }
  try {
    const timeRes = await sql`SELECT NOW() as current_time, version();`;
    const candCount = await sql`SELECT COUNT(*)::int as count FROM candidates WHERE id NOT LIKE '__SYSTEM_%';`;
    const partyCount = await sql`SELECT COUNT(*)::int as count FROM parties;`;
    const elecRes = await sql`SELECT id, title, type, status FROM election_config LIMIT 1;`;

    return {
      ok: true,
      provider: 'Neon Lakebase PostgreSQL',
      version: timeRes[0]?.version,
      serverTime: timeRes[0]?.current_time,
      candidatesCount: candCount[0]?.count || 0,
      partiesCount: partyCount[0]?.count || 0,
      election: elecRes[0] || null
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || err
    };
  }
}
