/**
 * Tugundagi litsenziya xizmati: markaziy server bergan imzolangan litsenziyani saqlaydi,
 * tekshiradi va amallarga ruxsatni hal qiladi. Internet bo'lmasa ham ishlaydi — litsenziya
 * muddati tugun soatiga qarab hisoblanadi (soatni orqaga surish hisobga olinadi).
 *
 * Rejimlar:
 *   off     — nazorat yo'q (testlar);
 *   auto    — tugun markaziy serverga ulangan bo'lsagina nazorat qilinadi (namoyish, ishlab chiqish);
 *   enforce — har doim nazorat qilinadi: ulanmagan tugun faqat ko'rish rejimida (ishchi muhit).
 */
import { type LicenseCapability, type LicensePayload, type LicenseStatus, evaluateLicense, licenseAllows, licenseDenialMessage } from '@pos-med/domain';
import { verifyLicense } from '@pos-med/domain/node';
import type { Db } from './db.ts';

export type LicenseMode = 'off' | 'auto' | 'enforce';

export interface NodeState {
  hubUrl: string | null;
  nodeId: string | null;
  tenantName: string | null;
  publicKey: string | null;
  licenseToken: string | null;
  lastContactAt: number | null;
  lastError: string | null;
  highWater: number | null;
}

/** Amal litsenziya sababli yopiq. HTTP 402 sifatida qaytadi. */
export class LicenseDenied extends Error {
  readonly code = 'SUBSCRIPTION';
  constructor(message: string, public readonly status: LicenseStatus) {
    super(message);
  }
}

const KEYS = { hubUrl: 'hub_url', nodeId: 'node_id', tenantName: 'tenant_name', publicKey: 'hub_public_key', licenseToken: 'license_token', lastContactAt: 'last_contact_at', lastError: 'last_error', highWater: 'high_water' } as const;

export class LicenseService {
  private cached: { at: number; state: NodeState } | null = null;

  constructor(
    private readonly db: Db,
    readonly mode: LicenseMode,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(key: string): Promise<string | null> {
    return (await this.db.query<{ value: string }>('select value from node_state where key = $1', [key])).rows[0]?.value ?? null;
  }

  async set(values: Record<string, string | null>): Promise<void> {
    for (const [key, value] of Object.entries(values)) {
      if (value === null) await this.db.query('delete from node_state where key = $1', [key]);
      else await this.db.query('insert into node_state (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_at = now()', [key, value]);
    }
    this.cached = null;
  }

  async state(): Promise<NodeState> {
    const nowMs = this.now().getTime();
    if (this.cached && Math.abs(nowMs - this.cached.at) < 3000) return this.cached.state;
    const rows = (await this.db.query<{ key: string; value: string }>('select key, value from node_state')).rows;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const num = (k: string) => (map.has(k) ? Number(map.get(k)) : null);
    const state: NodeState = {
      hubUrl: map.get(KEYS.hubUrl) ?? null, nodeId: map.get(KEYS.nodeId) ?? null, tenantName: map.get(KEYS.tenantName) ?? null,
      publicKey: map.get(KEYS.publicKey) ?? null, licenseToken: map.get(KEYS.licenseToken) ?? null,
      lastContactAt: num(KEYS.lastContactAt), lastError: map.get(KEYS.lastError) ?? null, highWater: num(KEYS.highWater),
    };
    // Tugun ko'rgan eng katta vaqt daqiqada bir yangilanadi: soatni orqaga surib muddatni cho'zib bo'lmaydi.
    if (state.highWater === null || nowMs > state.highWater + 60_000) {
      await this.db.query('insert into node_state (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_at = now()', [KEYS.highWater, String(nowMs)]);
      state.highWater = nowMs;
    }
    this.cached = { at: nowMs, state };
    return state;
  }

  payloadOf(state: NodeState): LicensePayload | null {
    if (!state.licenseToken || !state.publicKey) return null;
    return verifyLicense(state.licenseToken, state.publicKey);
  }

  /** Joriy obuna holati; null — nazorat qilinmayapti. */
  async status(): Promise<LicenseStatus | null> {
    if (this.mode === 'off') return null;
    const state = await this.state();
    if (this.mode === 'auto' && !state.nodeId) return null;
    return evaluateLicense(this.payloadOf(state), { now: this.now().getTime(), lastHubContactAt: state.lastContactAt, highWater: state.highWater });
  }

  async assert(capability: LicenseCapability): Promise<void> {
    const status = await this.status();
    if (status && !licenseAllows(status, capability)) throw new LicenseDenied(licenseDenialMessage(status, capability), status);
  }

  /** Filial va kassa soni tarif chegarasidan oshmasligini tekshiradi. */
  async assertLimit(kind: 'registers' | 'branches', currentCount: number): Promise<void> {
    const status = await this.status();
    if (!status) return;
    const max = kind === 'registers' ? status.maxRegisters : status.modules.includes('multi_branch') ? status.maxBranches : 1;
    if (currentCount >= max) {
      throw new LicenseDenied(kind === 'registers' ? `Tarifingiz bo'yicha kassalar soni ${max} tadan oshmaydi.` : `Tarifingiz bo'yicha filiallar soni ${max} tadan oshmaydi.`, status);
    }
  }
}

export const NODE_STATE_KEYS = KEYS;
