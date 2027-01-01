import fs from 'fs';
import path from 'path';

export const FIREBASE_CLIENT_CONFIG = {
  apiKey: process.env.FIREBASE_API_KEY || "AIzaSyBdB_zSmy3L1aLruPbddYSPHUMp0PbUVBQ",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "candidatura-cde-ea5e2.firebaseapp.com",
  databaseURL: (process.env.FIREBASE_DATABASE_URL || "https://candidatura-cde-ea5e2-default-rtdb.firebaseio.com").replace(/\/+$/, ""),
  projectId: process.env.FIREBASE_PROJECT_ID || "candidatura-cde-ea5e2",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "candidatura-cde-ea5e2.firebasestorage.app",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "133733122666",
  appId: process.env.FIREBASE_APP_ID || "1:133733122666:web:30667f6bfd543920eb4013"
};

export const RTDB_URL = FIREBASE_CLIENT_CONFIG.databaseURL;
const RTDB_AUTH = process.env.FIREBASE_DATABASE_SECRET || process.env.FIREBASE_AUTH_TOKEN || '';

export function sanitizeRtdbKey(key: string): string {
  return String(key || '')
    .trim()
    .replace(/[.#$\[\]/]/g, '_');
}

function buildUrl(dbPath: string, queryParams: Record<string, string> = {}): string {
  const cleanPath = dbPath.replace(/^\/+/, '').replace(/\/+$/, '');
  const base = cleanPath ? `${RTDB_URL}/${cleanPath}.json` : `${RTDB_URL}/.json`;
  const params = new URLSearchParams(queryParams);
  if (RTDB_AUTH) {
    params.set('auth', RTDB_AUTH);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

async function rtdbRequest<T = any>(
  dbPath: string,
  method: 'GET' | 'PUT' | 'PATCH' | 'POST' | 'DELETE' = 'GET',
  body?: any,
  queryParams: Record<string, string> = {},
  timeoutMs = 25000
): Promise<T> {
  const url = buildUrl(dbPath, queryParams);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Firebase RTDB ${method} ${dbPath} falhou (${res.status}): ${errText.slice(0, 200)}`);
    }

    const text = await res.text();
    if (!text) return null as T;
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

function isSystemRecord(c: any): boolean {
  if (!c) return true;
  const id = String(c.id || '');
  const office = String(c.office || c.position || '').toUpperCase();
  return (
    id.startsWith('__SYSTEM_') ||
    id.includes('SYSTEM_CONFIG') ||
    office.includes('SISTEMA')
  );
}

// Short-TTL in-memory caches invalidated immediately on every mutation
let candidatesCache: { data: any[]; ts: number } | null = null;
let electionCache: { data: any | null; ts: number } | null = null;
let partiesCache: { data: any[]; ts: number } | null = null;
let courtCredentialsCache: { data: any[]; ts: number } | null = null;
const CANDIDATES_CACHE_TTL_MS = 15000;
const META_CACHE_TTL_MS = 15000;

export function invalidateCandidatesCache(): void {
  candidatesCache = null;
}

function stripPdfForCandidateList(c: any): { record: any; pdf: string | null } {
  const pdf = c.proposalPdf || c.proposalpdf || null;
  const hasPdf = typeof pdf === 'string' && pdf.length > 50;
  const record = { ...c };
  delete record.proposalPdf;
  delete record.proposalpdf;
  record.hasProposalPdf = hasPdf || !!c.hasProposalPdf;
  record.id = String(c.id || '');
  record.number = String(c.number || '');
  record.office = c.office || c.position || '';
  record.position = c.position || record.office;
  record.fullName = c.fullName || c.full_name || c.fullname || '';
  record.full_name = record.fullName;
  record.ballotName = c.ballotName || c.ballot_name || c.ballotname || '';
  record.ballot_name = record.ballotName;
  record.partyId = c.partyId ?? c.partyid ?? c.party?.id ?? '';
  record.partyAcronym = c.partyAcronym || c.partyacronym || c.party?.acronym || '';
  record.partyName = c.partyName || c.partyname || c.party?.name || '';
  record.partyNumber = Number(c.partyNumber ?? c.partynumber ?? c.party?.number ?? 0);
  record.partyColor = c.partyColor || c.partycolor || c.party?.color || '#1e3a8a';
  record.partyGroup = c.partyGroup || c.partygroup || c.party?.group || 'Centro';
  record.state = c.state || c.stateId || 'Brookhaven';
  record.stateId = String(c.stateId || record.state).toLowerCase();
  record.city = c.city || c.cityId || 'ALL';
  record.cityId = c.cityId || record.city || 'ALL';
  record.status = String(c.status || 'pendente').toLowerCase();
  record.proposalsText = c.proposalsText || c.proposals || c.biography || '';
  record.proposals = record.proposalsText;
  record.tiktok = c.tiktok || '';
  record.viceName = c.viceName ?? c.vicename ?? null;
  record.coalition = c.coalition ?? null;
  record.photo = c.photo || '';
  return { record, pdf: hasPdf ? pdf : null };
}

// ----------------------------------------------------
// ELECTION CONFIG
// ----------------------------------------------------
export async function getFirebaseElection(): Promise<any | null> {
  if (electionCache && Date.now() - electionCache.ts < META_CACHE_TTL_MS) {
    return electionCache.data;
  }
  const data = await rtdbRequest('election', 'GET');
  const result = data && typeof data === 'object' && data.electionDate ? data : null;
  electionCache = { data: result, ts: Date.now() };
  return result;
}

export async function saveFirebaseElection(election: any): Promise<boolean> {
  if (!election || typeof election !== 'object') return false;
  const payload = {
    ...election,
    updatedAt: election.updatedAt || new Date().toISOString()
  };
  await rtdbRequest('election', 'PUT', payload);
  electionCache = { data: payload, ts: Date.now() };
  return true;
}

// ----------------------------------------------------
// PARTIES
// ----------------------------------------------------
export async function getFirebaseParties(): Promise<any[]> {
  if (partiesCache && Date.now() - partiesCache.ts < META_CACHE_TTL_MS) {
    return partiesCache.data;
  }
  const data = await rtdbRequest('parties', 'GET');
  if (!data) {
    partiesCache = { data: [], ts: Date.now() };
    return [];
  }
  const list = Array.isArray(data) ? data.filter(Boolean) : Object.values(data).filter(Boolean);
  const sorted = list.sort((a: any, b: any) => (Number(a.number) || 999) - (Number(b.number) || 999));
  partiesCache = { data: sorted, ts: Date.now() };
  return sorted;
}

export async function saveFirebaseParties(parties: any[]): Promise<boolean> {
  if (!Array.isArray(parties)) return false;
  const map: Record<string, any> = {};
  parties.forEach((p, idx) => {
    if (!p) return;
    const rawId = p.id !== undefined && p.id !== null && String(p.id).trim() !== '' ? String(p.id) : `party_${idx + 1}`;
    const key = sanitizeRtdbKey(rawId);
    map[key] = { ...p, id: p.id !== undefined ? p.id : rawId };
  });
  await rtdbRequest('parties', 'PUT', map);
  partiesCache = null;
  return true;
}

// ----------------------------------------------------
// COURT CREDENTIALS (SYNCED ACROSS DEVICES, NO PLAINTEXT)
// ----------------------------------------------------
function sanitizeCourtCredential(c: any): any | null {
  if (!c || !c.id) return null;
  const clean: Record<string, any> = { ...c };
  delete clean.pass;
  delete clean.password;
  delete clean.senha;
  delete clean.secret;
  return clean;
}

export async function getFirebaseCourtCredentials(forceFresh = false): Promise<any[]> {
  if (!forceFresh && courtCredentialsCache && Date.now() - courtCredentialsCache.ts < META_CACHE_TTL_MS) {
    return courtCredentialsCache.data;
  }
  const data = await rtdbRequest('courtCredentials', 'GET');
  if (!data) {
    courtCredentialsCache = { data: [], ts: Date.now() };
    return [];
  }
  const list = (Array.isArray(data) ? data : Object.values(data))
    .map(sanitizeCourtCredential)
    .filter(Boolean);
  courtCredentialsCache = { data: list, ts: Date.now() };
  return list;
}

export async function saveFirebaseCourtCredentials(credentials: any[]): Promise<number> {
  if (!Array.isArray(credentials)) return 0;
  const map: Record<string, any> = {};
  let count = 0;
  credentials.forEach((c) => {
    const clean = sanitizeCourtCredential(c);
    if (!clean) return;
    const key = sanitizeRtdbKey(String(clean.id));
    map[key] = clean;
    count++;
  });
  await rtdbRequest('courtCredentials', 'PUT', map);
  courtCredentialsCache = { data: Object.values(map), ts: Date.now() };
  return count;
}

// ----------------------------------------------------
// CANDIDATES & SEPARATED PDFs
// ----------------------------------------------------
export async function getFirebaseCandidates(forceFresh = false): Promise<any[]> {
  if (!forceFresh && candidatesCache && Date.now() - candidatesCache.ts < CANDIDATES_CACHE_TTL_MS) {
    return candidatesCache.data;
  }
  const data = await rtdbRequest('candidates', 'GET');
  if (!data) {
    candidatesCache = { data: [], ts: Date.now() };
    return [];
  }
  const rawList = Array.isArray(data) ? data.filter(Boolean) : Object.values(data).filter(Boolean);
  const filtered = rawList
    .filter((c: any) => !isSystemRecord(c))
    .map((c: any) => ({
      ...c,
      id: String(c.id || ''),
      number: String(c.number || ''),
      status: String(c.status || 'pendente').toLowerCase(),
      hasProposalPdf: c.hasProposalPdf !== false
    }))
    .sort((a: any, b: any) => {
      const tA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tB - tA;
    });

  candidatesCache = { data: filtered, ts: Date.now() };
  return filtered;
}

export async function resolveFirebaseCandidateKey(idOrProtocol: string): Promise<string | null> {
  const target = String(idOrProtocol || '').trim();
  if (!target) return null;

  const directKey = sanitizeRtdbKey(target);
  const directCheck = await rtdbRequest(`candidates/${directKey}/id`, 'GET').catch(() => null);
  if (directCheck !== null && directCheck !== undefined) {
    return directKey;
  }

  // Fallback: match by protocol or raw id field
  const all = await getFirebaseCandidates(true).catch(() => []);
  const found = all.find((c: any) => String(c.id) === target || String(c.protocol) === target);
  if (found && found.id) {
    return sanitizeRtdbKey(found.id);
  }
  return null;
}

export async function getFirebaseCandidatePdf(idOrProtocol: string): Promise<{ proposalPdf: string; ballotName?: string; protocol?: string } | null> {
  const target = String(idOrProtocol || '').trim();
  if (!target) return null;

  const directKey = sanitizeRtdbKey(target);
  const direct = await rtdbRequest(`candidatePdfs/${directKey}`, 'GET').catch(() => null);
  if (direct && typeof direct === 'object' && direct.proposalPdf && direct.proposalPdf.length > 50) {
    return direct;
  }
  if (typeof direct === 'string' && direct.length > 50) {
    return { proposalPdf: direct };
  }

  // Try resolving by protocol
  const resolvedKey = await resolveFirebaseCandidateKey(target);
  if (resolvedKey && resolvedKey !== directKey) {
    const resolved = await rtdbRequest(`candidatePdfs/${resolvedKey}`, 'GET').catch(() => null);
    if (resolved && typeof resolved === 'object' && resolved.proposalPdf && resolved.proposalPdf.length > 50) {
      return resolved;
    }
  }
  return null;
}

export async function saveFirebaseCandidatePdf(
  id: string,
  proposalPdf: string,
  meta?: { ballotName?: string; protocol?: string }
): Promise<boolean> {
  if (!id || !proposalPdf || proposalPdf.length < 50) return false;
  const key = sanitizeRtdbKey(id);
  await rtdbRequest(`candidatePdfs/${key}`, 'PUT', {
    proposalPdf,
    ballotName: meta?.ballotName || '',
    protocol: meta?.protocol || '',
    updatedAt: new Date().toISOString()
  });
  return true;
}

export async function saveFirebaseCandidate(cand: any): Promise<any> {
  if (!cand || !cand.id) {
    throw new Error('Candidatura sem identificador (id).');
  }
  const key = sanitizeRtdbKey(cand.id);
  const { record, pdf } = stripPdfForCandidateList(cand);
  record.id = String(cand.id);
  record.updatedAt = new Date().toISOString();
  if (!record.createdAt) {
    record.createdAt = record.updatedAt;
  }

  await rtdbRequest(`candidates/${key}`, 'PUT', record);
  if (pdf) {
    await saveFirebaseCandidatePdf(key, pdf, {
      ballotName: record.ballotName,
      protocol: record.protocol
    });
  }
  invalidateCandidatesCache();
  return record;
}

export async function updateFirebaseCandidate(idOrProtocol: string, patch: any): Promise<any | null> {
  const key = (await resolveFirebaseCandidateKey(idOrProtocol)) || sanitizeRtdbKey(idOrProtocol);
  const pdf = patch.proposalPdf || patch.proposalpdf || null;
  const cleanPatch = { ...patch };
  delete cleanPatch.proposalPdf;
  delete cleanPatch.proposalpdf;
  cleanPatch.updatedAt = new Date().toISOString();

  if (typeof pdf === 'string' && pdf.length > 50) {
    cleanPatch.hasProposalPdf = true;
    await saveFirebaseCandidatePdf(key, pdf, {
      ballotName: cleanPatch.ballotName,
      protocol: cleanPatch.protocol
    });
  }

  const updated = await rtdbRequest(`candidates/${key}`, 'PATCH', cleanPatch);
  invalidateCandidatesCache();
  return updated;
}

export async function updateFirebaseCandidateStatus(
  idOrProtocol: string,
  status: string,
  reason?: string,
  reviewer?: string
): Promise<boolean> {
  const key = await resolveFirebaseCandidateKey(idOrProtocol);
  if (!key) return false;

  const validStatus = String(status || 'pendente').toLowerCase();
  const patch: Record<string, any> = {
    status: validStatus,
    updatedAt: new Date().toISOString()
  };
  if (validStatus === 'pendente') {
    patch.rejectionReason = null;
    patch.judgedBy = null;
    patch.judgedAt = null;
    if (reason) patch.reopenReason = reason;
    if (reviewer) patch.reopenedBy = reviewer;
  } else {
    if (reason !== undefined) patch.rejectionReason = reason || null;
    if (reviewer !== undefined) patch.judgedBy = reviewer || null;
    patch.judgedAt = patch.updatedAt;
  }

  await rtdbRequest(`candidates/${key}`, 'PATCH', patch);
  invalidateCandidatesCache();
  return true;
}

export async function deleteFirebaseCandidate(idOrProtocol: string): Promise<boolean> {
  const key = (await resolveFirebaseCandidateKey(idOrProtocol)) || sanitizeRtdbKey(idOrProtocol);
  await Promise.all([
    rtdbRequest(`candidates/${key}`, 'DELETE'),
    rtdbRequest(`candidatePdfs/${key}`, 'DELETE').catch(() => null)
  ]);
  invalidateCandidatesCache();
  return true;
}

export async function purgeFirebaseCandidates(): Promise<number> {
  const shallow = await rtdbRequest<Record<string, boolean> | null>('candidates', 'GET', undefined, { shallow: 'true' });
  const count = shallow ? Object.keys(shallow).length : 0;
  await Promise.all([
    rtdbRequest('candidates', 'DELETE'),
    rtdbRequest('candidatePdfs', 'DELETE').catch(() => null)
  ]);
  invalidateCandidatesCache();
  return count;
}

// ----------------------------------------------------
// AUDIT LOGS
// ----------------------------------------------------
export async function saveFirebaseAuditLog(entry: any): Promise<boolean> {
  if (!entry) return false;
  const id = sanitizeRtdbKey(entry.id || `audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  await rtdbRequest(`auditLogs/${id}`, 'PUT', {
    ...entry,
    id,
    createdAt: entry.createdAt || new Date().toISOString()
  }).catch(() => null);
  return true;
}

export async function getFirebaseAuditLogs(): Promise<any[]> {
  const data = await rtdbRequest('auditLogs', 'GET').catch(() => null);
  if (!data) return [];
  const list = Array.isArray(data) ? data.filter(Boolean) : Object.values(data).filter(Boolean);
  return list.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
}

// ----------------------------------------------------
// HEALTH CHECK
// ----------------------------------------------------
export async function testFirebaseHealth(): Promise<any> {
  const started = Date.now();
  const [election, partyKeys, candKeys] = await Promise.all([
    rtdbRequest<any>('election', 'GET'),
    rtdbRequest<Record<string, boolean> | null>('parties', 'GET', undefined, { shallow: 'true' }),
    rtdbRequest<Record<string, boolean> | null>('candidates', 'GET', undefined, { shallow: 'true' })
  ]);
  const latencyMs = Date.now() - started;

  return {
    ok: true,
    status: 'online',
    provider: 'Firebase Realtime Database',
    projectId: FIREBASE_CLIENT_CONFIG.projectId,
    databaseURL: RTDB_URL,
    latencyMs,
    candidatesCount: candKeys ? Object.keys(candKeys).length : 0,
    partiesCount: partyKeys ? Object.keys(partyKeys).length : 0,
    election: election || null,
    serverTime: new Date().toISOString()
  };
}

// ----------------------------------------------------
// INITIALIZATION & SEEDING
// ----------------------------------------------------
export async function initFirebaseDatabase(): Promise<boolean> {
  console.log(`[Firebase RTDB] Conectando a ${RTDB_URL} (projeto: ${FIREBASE_CLIENT_CONFIG.projectId})...`);
  try {
    const dataDir = path.join(process.cwd(), 'data');
    const electionFile = path.join(dataDir, 'election.json');
    const dbFile = path.join(dataDir, 'database.json');

    const [existingElection, existingParties, existingCandKeys] = await Promise.all([
      rtdbRequest('election', 'GET').catch(() => null),
      rtdbRequest('parties', 'GET', undefined, { shallow: 'true' }).catch(() => null),
      rtdbRequest('candidates', 'GET', undefined, { shallow: 'true' }).catch(() => null)
    ]);

    // 1. Seed election if empty
    if (!existingElection || !existingElection.electionDate) {
      let electionData: any = {
        id: 'elec_2026',
        title: 'Eleições Gerais de Brookasil 2026',
        type: 'Federal',
        status: 'open',
        applicationStart: '2026-08-01T00:00:00.000Z',
        applicationEnd: '2026-10-15T23:59:59.000Z',
        electionDate: '2026-10-25T08:00:00.000Z',
        vagas: {
          Presidente: 8,
          Governador: 8,
          Senador: 16,
          'Deputado Federal': 16,
          'Deputado Estadual': 16
        },
        updatedAt: new Date().toISOString()
      };
      if (fs.existsSync(electionFile)) {
        try {
          electionData = JSON.parse(fs.readFileSync(electionFile, 'utf-8'));
        } catch {}
      }
      await saveFirebaseElection(electionData);
      console.log('[Firebase RTDB] Configuração da eleição federal inicializada.');
    }

    const localDb = fs.existsSync(dbFile)
      ? JSON.parse(fs.readFileSync(dbFile, 'utf-8'))
      : { parties: [], candidacies: [] };

    // 2. Seed parties if empty
    const partyCount = existingParties ? Object.keys(existingParties).length : 0;
    if (partyCount === 0 && Array.isArray(localDb.parties) && localDb.parties.length > 0) {
      await saveFirebaseParties(localDb.parties);
      console.log(`[Firebase RTDB] ${localDb.parties.length} partidos inicializados.`);
    }

    // 3. Report candidates count (never auto-re-seed deleted candidates!)
    const candCount = existingCandKeys ? Object.keys(existingCandKeys).length : 0;
    invalidateCandidatesCache();
    console.log(`[Firebase RTDB] Conectado! ${candCount} candidaturas e ${partyCount} partidos ativos.`);

    return true;
  } catch (err: any) {
    console.error('[Firebase RTDB] Erro na inicialização:', err?.message || err);
    return false;
  }
}
