/** Ayouni client SDK. Uses the deployed API by default; configuration is optional. */

export type Failure = { success: false; message: string };
export type Success = { success: true; message?: string };
export type Result<T extends object = Record<never, never>> = Failure | (Success & T);
export type Identity = { username: string; email?: never } | { email: string; username?: never };
export type AppScope = { toolToken?: string | null };
export type DataCredential =
  | { userToken: string; userToolToken?: never }
  | { userToolToken: string; userToken?: never };
export type ToolQuery = { username: string; toolname: string };
export type ToolInfo = { username: string; toolname: string; toolRef: string; info: string; owned: boolean; toolToken?: string };
export type AccessMode = '$PUBLIC' | '$PROTECTED' | '$PRIVATE';
export type AccessEntry = { username: string; toolname: string; type: AccessMode };
export type DataTarget = { toolname: string; username: string; modeltype: string; modelid: string; modeltypeinfo?: string; modelidinfo?: string };
export type DataItem = DataCredential & { target: DataTarget };
export type SetDataItem = DataItem & { access?: readonly (AccessEntry | string)[]; value: unknown };
export type ReadInfoItem = DataCredential & { target: { toolname?: readonly string[]; modeltype?: readonly string[]; modelid?: readonly string[] } };
export type DataRecord = DataTarget & { toolRef: string; value: unknown };
export type ModelInfo = { toolname: string; toolRef: string; modeltype: string; modeltypeinfo: string; modelid: string; modelidinfo: string; modelifinfo: string };
export type RegistryEntry = { toolname: string; username: string; userToolToken: string };
export type Verification = { username: string; previousUsername?: string; passwordChanged?: boolean } & (
  | { token: { type: 'userToken'; value: string }; toolname?: never; toolRef?: never; toolId?: never }
  | { token: { type: 'userToolToken'; value: string }; toolname: string; toolRef: string; toolId: string }
);

type Key = Pick<RegistryEntry, 'toolname' | 'username'>;
type PlatformSession = { username: string; value: string };
type Store = { registry: RegistryEntry[]; active: Key | null; platform: PlatformSession | null; toolIds: Record<string, string> };
const DEFAULT_API_URL = 'https://baas-api-3uuw.onrender.com/';
const STORAGE_KEY = 'ayouni.session.v1';
export const ALL_USER_TOOL_TOKEN: RegistryEntry[] = [];
export let ACTIVE_USER_TOOL_TOKEN: string | null = null;
let platform: PlatformSession | null = null;
let active: Key | null = null;
let toolIds: Record<string, string> = Object.create(null) as Record<string, string>;
let apiOverride: string | undefined;
let appAuthOverride: string | undefined;

function fail(message: string): Failure { return { success: false, message }; }
function normalized(value: string): string { return value.trim().toLowerCase(); }
function validName(value: string): boolean { return /^[a-z0-9][a-z0-9_.-]{1,63}$/.test(value); }
function validTool(value: string): boolean {
  const parts = value.split('/');
  return parts.length <= 2 && parts.every(validName);
}
function appToken(value: string): boolean { return /^aut_[A-Za-z0-9_-]{43}$/.test(value); }
function platformToken(value: string): boolean { return /^au_[A-Za-z0-9_-]{43}$/.test(value); }
function same(a: Key | null, b: Key): boolean { return a?.toolname === b.toolname && a.username === b.username; }
function resolveActive(): void {
  const entry = active && ALL_USER_TOOL_TOKEN.find(item => same(active, item));
  ACTIVE_USER_TOOL_TOKEN = entry ? entry.userToolToken : null;
  if (!entry) active = null;
}
function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}
function persist(): void {
  resolveActive();
  const state: Store = { registry: ALL_USER_TOOL_TOKEN, active, platform, toolIds };
  try { storage()?.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { /* Keep this tab functional if storage is unavailable. */ }
}
function restore(): void {
  const local = storage();
  if (!local) return;
  try {
    const raw = local.getItem(STORAGE_KEY);
    const state = (raw ? JSON.parse(raw) : {}) as Partial<Store> | null;
    const list = new Map<string, RegistryEntry>();
    for (const item of Array.isArray(state?.registry) ? state.registry : []) {
      if (!item || typeof item.toolname !== 'string' || typeof item.username !== 'string' || typeof item.userToolToken !== 'string') continue;
      if (!validTool(item.toolname) || !validName(item.username) || !appToken(item.userToolToken)) continue;
      list.set(`${item.toolname}/${item.username}`, { toolname: item.toolname, username: item.username, userToolToken: item.userToolToken });
    }
    ALL_USER_TOOL_TOKEN.splice(0, ALL_USER_TOOL_TOKEN.length, ...list.values());
    const saved = state?.platform;
    platform = saved && typeof saved.username === 'string' && validName(saved.username) && typeof saved.value === 'string' && platformToken(saved.value) ? saved : null;
    active = state?.active ?? null;
    toolIds = Object.create(null) as Record<string, string>;
    if (state?.toolIds && typeof state.toolIds === 'object') {
      for (const [ref, id] of Object.entries(state.toolIds)) if (validTool(ref) && typeof id === 'string') toolIds[ref] = id;
    }
    resolveActive();
  } catch { /* A malformed or unavailable store must not break imports. */ }
}
if (typeof window !== 'undefined') {
  restore();
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) restore(); });
}

/** Optional: override the default API with a server base URL or full /ayouni endpoint. */
export function configureAyouni(config: { apiUrl: string; appAuthUrl?: string }): void {
  apiOverride = config.apiUrl;
  appAuthOverride = config.appAuthUrl;
}
function baseUrl(): string {
  const env = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_AYOUNI_API_URL : undefined;
  const base = (apiOverride?.trim() || env?.trim() || DEFAULT_API_URL).replace(/\/+$/, '');
  return base.endsWith('/ayouni') ? base : `${base}/ayouni`;
}
async function call<T extends object>(operation: string, payload: object, appAuth = false): Promise<Result<T>> {
  try {
    const appRelay = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_AYOUNI_APP_AUTH_URL : undefined;
    const endpoint = (appAuth ? (appAuthOverride ?? appRelay)?.trim().replace(/\/+$/, '') : undefined) || baseUrl();
    if (typeof window === 'undefined' && !/^https?:\/\//i.test(endpoint)) return fail('Configure an absolute Ayouni API URL for server calls.');
    const response = await fetch(`${endpoint}/${operation}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(payload),
    });
    if (!response.ok) return fail(`Ayouni request failed (HTTP ${response.status}).`);
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || typeof (data as { success?: unknown }).success !== 'boolean') return fail('Invalid Ayouni response.');
    return data as Result<T>;
  } catch { return fail('Could not complete the Ayouni request. Check the API URL, connection, and request data.'); }
}
function scoped<T extends AppScope>(input: T): Failure | T {
  if (typeof window !== 'undefined' && input.toolToken != null && input.toolToken !== '$APP_CONFIGURED') {
    return fail('Do not pass an app owner credential to browser code. Use $APP_CONFIGURED or call from the app server.');
  }
  return input;
}
function isFailure(value: object): value is Failure { return 'success' in value && value.success === false; }
function resolvePlatform(value: string): string | Failure {
  if (value === '$PLATFORM_SELF') return platform?.value ?? fail('No platform session. Verify with the platform first.');
  return value || fail('Provide a userToken.');
}
function resolveApp(value: string): string | Failure {
  if (value === '$APP_SELF') return ACTIVE_USER_TOOL_TOKEN ?? fail('No active app session. Verify with an app or load a saved session.');
  return value || fail('Provide a userToolToken.');
}
function appEntry(toolname: string, username: string): RegistryEntry | Failure {
  const tool = normalized(toolname);
  const user = normalized(username);
  if (!validTool(tool) || !validName(user)) return fail('Invalid toolname or username.');
  if (tool.includes('/')) return ALL_USER_TOOL_TOKEN.find(entry => same(entry, { toolname: tool, username: user })) ?? fail('No saved app session for that tool and user.');
  const hits = ALL_USER_TOOL_TOKEN.filter(entry => entry.username === user && entry.toolname.split('/').pop() === tool);
  if (hits.length > 1) return fail('Tool name is ambiguous. Use ownerUsername/toolname.');
  return hits[0] ?? fail('No saved app session for that tool and user.');
}
function upsert(entry: RegistryEntry): void {
  const i = ALL_USER_TOOL_TOKEN.findIndex(item => same(item, entry));
  if (i < 0) ALL_USER_TOOL_TOKEN.push(entry); else ALL_USER_TOOL_TOKEN[i] = entry;
}

export function pushUserToolToken(toolname: string, username: string, userToolToken: string): Result;
export function pushUserToolToken(entry: RegistryEntry): Result;
export function pushUserToolToken(input: string | RegistryEntry, username?: string, userToolToken?: string): Result {
  if (typeof window === 'undefined') return fail('The app-session registry is only available in the browser.');
  const entry = typeof input === 'string' ? { toolname: input, username: username ?? '', userToolToken: userToolToken ?? '' } : input;
  const tool = normalized(entry.toolname);
  const user = normalized(entry.username);
  if (!validTool(tool) || !validName(user) || !appToken(entry.userToolToken)) return fail('Invalid toolname, username, or userToolToken.');
  const existing = appEntry(tool, user);
  if (isFailure(existing) && existing.message.includes('ambiguous')) return existing;
  upsert({ toolname: isFailure(existing) ? tool : existing.toolname, username: user, userToolToken: entry.userToolToken });
  persist();
  return { success: true };
}
export function loadUserToolToken(toolname: string, username: string): string | Failure;
export function loadUserToolToken(key: Key): string | Failure;
export function loadUserToolToken(input: string | Key, username?: string): string | Failure {
  if (typeof window === 'undefined') return fail('The app-session registry is only available in the browser.');
  const entry = appEntry(typeof input === 'string' ? input : input.toolname, typeof input === 'string' ? username ?? '' : input.username);
  if (isFailure(entry)) return entry;
  active = { toolname: entry.toolname, username: entry.username };
  persist();
  return entry.userToolToken;
}

function saveVerification(result: Success & Verification): void {
  if (typeof window === 'undefined') return; // Never store user sessions in a shared server singleton.
  const old = result.previousUsername ?? result.username;
  for (let i = ALL_USER_TOOL_TOKEN.length - 1; i >= 0; i--) {
    const entry = ALL_USER_TOOL_TOKEN[i];
    if (entry.username !== old) continue;
    if (result.passwordChanged) ALL_USER_TOOL_TOKEN.splice(i, 1);
    else if (old !== result.username) ALL_USER_TOOL_TOKEN[i] = { ...entry, username: result.username };
  }
  if (active?.username === old && old !== result.username && !result.passwordChanged) active = { ...active, username: result.username };
  if (old !== result.username) {
    for (const [ref, id] of Object.entries(toolIds)) {
      if (!ref.startsWith(`${old}/`)) continue;
      const next = `${result.username}/${ref.slice(old.length + 1)}`;
      for (let i = 0; i < ALL_USER_TOOL_TOKEN.length; i++) {
        const entry = ALL_USER_TOOL_TOKEN[i];
        if (entry.toolname === ref) ALL_USER_TOOL_TOKEN[i] = { ...entry, toolname: next };
      }
      if (active?.toolname === ref) active = { ...active, toolname: next };
      delete toolIds[ref];
      toolIds[next] = id;
    }
  }
  if (platform?.username === old) {
    if (result.passwordChanged) platform = null;
    else if (old !== result.username) platform = { ...platform, username: result.username };
  }
  if (result.token.type === 'userToken') platform = { username: result.username, value: result.token.value };
  else if (result.toolRef && result.toolname && result.toolId) {
    const ref = result.toolRef;
    for (const [previousRef, id] of Object.entries(toolIds)) {
      if (previousRef === ref || id !== result.toolId) continue;
      for (let i = ALL_USER_TOOL_TOKEN.length - 1; i >= 0; i--) {
        const entry = ALL_USER_TOOL_TOKEN[i];
        if (entry.toolname !== previousRef) continue;
        ALL_USER_TOOL_TOKEN.splice(i, 1);
        if (!ALL_USER_TOOL_TOKEN.some(other => same(other, { toolname: ref, username: entry.username }))) upsert({ ...entry, toolname: ref });
      }
      delete toolIds[previousRef];
    }
    toolIds[ref] = result.toolId;
    const entry = { toolname: ref, username: result.username, userToolToken: result.token.value };
    const bare = ALL_USER_TOOL_TOKEN.findIndex(other => same(other, { toolname: result.toolname!, username: result.username }) && other.userToolToken === entry.userToolToken);
    if (bare >= 0) ALL_USER_TOOL_TOKEN.splice(bare, 1);
    upsert(entry);
    active = { toolname: ref, username: result.username };
  }
  persist();
}

export async function registerUser(input: AppScope & { username: string; email: string; password: string }): Promise<Result> {
  const value = scoped(input); return isFailure(value) ? value : call('registerUser', value, value.toolToken === '$APP_CONFIGURED');
}
export async function loginUser(input: AppScope & Identity & { password: string }): Promise<Result> {
  const value = scoped(input); return isFailure(value) ? value : call('loginUser', value, value.toolToken === '$APP_CONFIGURED');
}
export async function requestOTP(input: AppScope & Identity): Promise<Result> {
  const value = scoped(input); return isFailure(value) ? value : call('requestOTP', value, value.toolToken === '$APP_CONFIGURED');
}
export async function verifyUser(input: AppScope & Identity & { otp: string; newPassword?: string; newUsername?: string }): Promise<Result<Verification>> {
  const value = scoped(input);
  if (isFailure(value)) return value;
  const response = await call<Verification>('verifyUser', value, value.toolToken === '$APP_CONFIGURED');
  if (response.success) saveVerification(response);
  return response;
}
export async function generateTool(input: { userToken: string; toolname: string; info: string }): Promise<Result<{ toolToken: string; toolRef: string }>> {
  const token = resolvePlatform(input.userToken);
  return typeof token === 'string' ? call('generateTool', { ...input, userToken: token }) : token;
}
export async function findTool(input: { userToken: string; target: readonly ToolQuery[] }): Promise<Result<{ info: string; toolToken: string[]; tools: ToolInfo[] }>> {
  const token = resolvePlatform(input.userToken);
  return typeof token === 'string' ? call('findTool', { ...input, userToken: token }) : token;
}
async function batch<T extends object>(operation: string, input: { value: readonly DataCredential[] } | readonly DataCredential[]): Promise<Result<T>> {
  const list = 'value' in input ? input.value : input;
  if (!Array.isArray(list)) return fail('Provide a value array.');
  const value = [];
  for (const item of list as readonly DataCredential[]) {
    if (!item || typeof item !== 'object') return fail('Invalid batch item.');
    if ((item.userToken === undefined) === (item.userToolToken === undefined)) return fail('Provide exactly one userToken or userToolToken per item.');
    const token = item.userToken !== undefined ? resolvePlatform(item.userToken) : resolveApp(item.userToolToken!);
    if (typeof token !== 'string') return token;
    value.push(item.userToken !== undefined ? { ...item, userToken: token } : { ...item, userToolToken: token });
  }
  return call(operation, { value });
}
export function readInfo(input: { value: readonly ReadInfoItem[] } | readonly ReadInfoItem[]): Promise<Result<{ info: ModelInfo[][] }>> { return batch('readInfo', input); }
export function setData(input: { value: readonly SetDataItem[] } | readonly SetDataItem[]): Promise<Result> { return batch('setData', input); }
export function getData(input: { value: readonly DataItem[] } | readonly DataItem[]): Promise<Result<{ data: DataRecord[][] }>> { return batch('getData', input); }
export function deleteData(input: { value: readonly DataItem[] } | readonly DataItem[]): Promise<Result> { return batch('deleteData', input); }
