/** Ayouni Next.js SDK. Import into a Client Component for browser sessions. */
export type Result = { success: boolean; message?: string };
export type Failure = { success: false; message?: string };
export type Success<T> = { success: true; message?: string } & T;
export type AuthScope = { toolToken?: string | null };
export type Identity = { username: string; email?: never } | { email: string; username?: never };
export type Credentials = { userToken: string; userToolToken?: never } | { userToolToken: string; userToken?: never };
export type AuthToken = { type: 'userToken' | 'userToolToken'; value: string };
export type ToolSession = { toolname: string; username: string; userToolToken: string };
export type ToolTarget = { username: string; toolname: string };
export type InfoTarget = { toolname?: string[]; modeltype?: string[]; modelid?: string[] };
export type DataTarget = { toolname: string; username: string; modeltype: string; modeltypeinfo?: string; modelid: string; modelidinfo?: string };
export type ModelInfo = { toolname: string; modeltype: string; modeltypeinfo: string; modelid: string; modelifinfo: string };
export type Batch<T> = { value: T[] };
export type DataEntry = DataTarget & { value: unknown };
export const ALL_USER_TOOL_TOKEN: ToolSession[] = [];
export let ACTIVE_USER_TOOL_TOKEN: string | null = null;
const KEY = 'ayouni.session.v1';
type Selection = Pick<ToolSession, 'toolname' | 'username'>;
type State = { platform: string | null; platformUsername?: string | null; apps: ToolSession[]; active: Selection | null };
let platform: string | null = null;
let platformUsername: string | null = null;
let active: Selection | null = null;
const failure = (message?: string): Failure => ({ success: false, message });
const browser = () => typeof window !== 'undefined';
const same = (a: Selection, b: Selection | null) => b !== null && a.toolname === b.toolname && a.username === b.username;
const normalize = (entry: Selection): Selection => ({ toolname: entry.toolname.trim().toLowerCase(), username: entry.username.trim().toLowerCase() });
const hasSelection = (v: unknown): v is Selection => {
  if (!v || typeof v !== 'object') return false;
  const item = v as Partial<Selection>;
  return typeof item.toolname === 'string' && !!item.toolname && typeof item.username === 'string' && !!item.username;
};
function sync(state?: State) {
  const apps = (state?.apps ?? []).filter(entry => hasSelection(entry) && typeof entry.userToolToken === 'string' && !!entry.userToolToken);
  ALL_USER_TOOL_TOKEN.splice(0, ALL_USER_TOOL_TOKEN.length, ...apps);
  platform = typeof state?.platform === 'string' ? state.platform : null;
  platformUsername = typeof state?.platformUsername === 'string' ? state.platformUsername : null;
  active = hasSelection(state?.active) ? state!.active : null;
  const entry = apps.find(item => same(item, active));
  ACTIVE_USER_TOOL_TOKEN = entry?.userToolToken ?? null;
  if (!entry) active = null;
}
function restore() {
  if (!browser()) return;
  let raw: string | null;
  try { raw = window.localStorage.getItem(KEY); } catch { return; }
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || !Array.isArray(parsed.apps)) sync();
    else sync(parsed as State);
  } catch { sync(); }
}
function persist(next: State) {
  if (!browser()) return false;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { return false; }
  sync(next);
  return true;
}
if (browser()) {
  restore();
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) restore(); });
}
function update(entry: ToolSession, activate: boolean, previousUsername?: string, invalidateAll = false): boolean {
  restore();
  const key = normalize(entry);
  let apps = [...ALL_USER_TOOL_TOKEN];
  let selection = active;
  if (previousUsername && previousUsername !== key.username) {
    apps = apps.map(item => item.username === previousUsername ? { ...item, username: key.username } : item);
    if (selection?.username === previousUsername) selection = { ...selection, username: key.username };
  }
  if (invalidateAll) apps = apps.filter(item => item.username !== key.username);
  apps = apps.filter(item => !same(item, key));
  apps.push({ ...key, userToolToken: entry.userToolToken });
  const matchesPlatform = platformUsername === key.username || (!!previousUsername && platformUsername === previousUsername);
  const clearPlatform = invalidateAll && matchesPlatform;
  return persist({ platform: clearPlatform ? null : platform, platformUsername: clearPlatform ? null : matchesPlatform ? key.username : platformUsername,
    apps, active: activate ? key : selection });
}
async function call<T extends object>(operation: string, payload: object): Promise<Success<T> | Failure> {
  try {
    const base = browser() ? '/ayouni-api' : process.env.AYOUNI_SERVER_API_URL?.replace(/\/+$/, '');
    if (!base) return failure('Set AYOUNI_SERVER_API_URL for server-side SDK calls.');
    const response = await fetch(`${base}/${operation}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), cache: 'no-store', credentials: 'omit',
    });
    const data = await response.json();
    if (data?.success === false) return failure(typeof data.message === 'string' ? data.message : 'Request failed.');
    if (!response.ok || data?.success !== true) return failure(`Invalid API response (HTTP ${response.status}).`);
    return data as Success<T>;
  } catch { return failure('Could not reach the Ayouni API or read its response.'); }
}
function scopeError(scope: AuthScope): Failure | undefined {
  if (browser() && scope.toolToken != null && scope.toolToken !== '$APP_CONFIGURED') {
    return failure('Do not pass an app owner secret in the browser. Use $APP_CONFIGURED.');
  }
}
function resolveToken(token: string, type: 'userToken' | 'userToolToken'): string {
  if (token === '$PLATFORM_SELF' && type === 'userToken' && browser()) {
    if (platform) return platform;
    throw new Error('No saved platform session. Verify on the platform first.');
  }
  if (token === '$APP_SELF' && type === 'userToolToken' && browser()) {
    if (ACTIVE_USER_TOOL_TOKEN) return ACTIVE_USER_TOOL_TOKEN;
    throw new Error('No active app session. Verify or load a saved app token first.');
  }
  if (!token || token.startsWith('$')) throw new Error('Provide a token of the correct type. SELF aliases require a browser session.');
  return token;
}
async function batch<T extends Credentials, R extends object>(operation: string, input: Batch<T>) {
  try {
    restore();
    const value = input.value.map(item => {
      if (typeof item.userToolToken === 'string' && item.userToken === undefined) {
        return { ...item, userToolToken: resolveToken(item.userToolToken, 'userToolToken') };
      }
      if (typeof item.userToken === 'string' && item.userToolToken === undefined) {
        return { ...item, userToken: resolveToken(item.userToken, 'userToken') };
      }
      throw new Error('Each item requires exactly one userToken or userToolToken.');
    });
    return call<R>(operation, { value });
  } catch (error) { return failure(error instanceof Error ? error.message : 'Invalid request.'); }
}

/** Register a global identity; call requestOTP next. */
export async function registerUser(input: AuthScope & { username: string; email: string; password: string }): Promise<Result> {
  return scopeError(input) ?? call('registerUser', input);
}
/** Check the password and request a login OTP. Does not issue a session. */
export async function loginUser(input: AuthScope & Identity & { password: string }): Promise<Result> {
  restore();
  const result = scopeError(input) ?? await call('loginUser', input);
  restore();
  return result;
}
/** Request a passwordless or recovery OTP for the selected scope. */
export async function requestOTP(input: AuthScope & Identity): Promise<Result> {
  return scopeError(input) ?? call('requestOTP', input);
}
/** Redeem the OTP, persisting the matching browser session on success. */
export async function verifyUser(input: AuthScope & Identity & { otp: string; newPassword?: string; newUsername?: string }): Promise<Success<{ token: AuthToken }> | Failure> {
  const rejected = scopeError(input);
  if (rejected) return rejected;
  const result = await call<{ token: AuthToken; username: string; toolname?: string; previousUsername?: string; passwordChanged?: boolean }>('verifyUser', input);
  if (!result.success) return result;
  const { token, username, toolname, previousUsername, passwordChanged } = result;
  if (!token?.value || token.type !== (input.toolToken == null ? 'userToken' : 'userToolToken') || !username || (token.type === 'userToolToken' && !toolname)) return failure('The API returned an invalid session.');
  let saved = true;
  if (browser()) {
    if (token.type === 'userToolToken' && toolname) saved = update({ toolname, username, userToolToken: token.value }, true, previousUsername, passwordChanged);
    else {
      restore();
      let apps = [...ALL_USER_TOOL_TOKEN];
      let selection = active;
      if (previousUsername && previousUsername !== username) {
        apps = apps.map(item => item.username === previousUsername ? { ...item, username } : item);
        if (selection?.username === previousUsername) selection = { ...selection, username };
      }
      if (passwordChanged) apps = apps.filter(item => item.username !== username);
      saved = persist({ platform: token.value, platformUsername: username, apps, active: selection });
    }
  }
  return { success: true, token, ...(!saved ? { message: 'Verified, but browser storage is unavailable. Use the returned token explicitly.' } : {}) };
}
/** Create or rotate an owner credential. Copy it into server-only environment settings. */
export async function generateTool(input: { userToken: string; toolname: string; info: string }): Promise<Success<{ toolToken: string }> | Failure> {
  try {
    restore();
    return call<{ toolToken: string }>('generateTool', { ...input, userToken: resolveToken(input.userToken, 'userToken') });
  } catch (e) { return failure((e as Error).message); }
}
/** Find credentials for tools owned by the caller; never rotates them. */
export async function findTool(input: { userToken: string; target: ToolTarget[] }): Promise<Success<{ info: string; toolToken: string[] }> | Failure> {
  try {
    restore();
    return call<{ info: string; toolToken: string[] }>('findTool', { ...input, userToken: resolveToken(input.userToken, 'userToken') });
  } catch (e) { return failure((e as Error).message); }
}
/** Save a token locally. Only refresh the active token when replacing the active entry. */
export async function pushUserToolToken(input: ToolSession): Promise<Result> {
  if (!hasSelection(input) || typeof input.userToolToken !== 'string' || !input.userToolToken.startsWith('aut_')) return failure('Provide a toolname, username, and explicit userToolToken.');
  const key = normalize(input);
  if (!key.toolname || !key.username) return failure('Provide a toolname and username.');
  return update(input, false) ? { success: true } : failure('Browser localStorage is unavailable.');
}
/** Activate a saved browser token without changing the saved entries. */
export async function loadUserToolToken(input: Selection): Promise<string | Failure> {
  if (!hasSelection(input)) return failure('Provide a toolname and username.');
  restore();
  const key = normalize(input);
  const entry = ALL_USER_TOOL_TOKEN.find(item => same(item, key));
  if (!entry) return failure('No saved userToolToken for this app and username.');
  return persist({ platform, platformUsername, apps: [...ALL_USER_TOOL_TOKEN], active: key }) ? entry.userToolToken : failure('Browser localStorage is unavailable.');
}
/** Read accessible metadata; output groups follow input order. */
export async function readInfo(input: Batch<Credentials & { target: InfoTarget }>) {
  return batch<Credentials & { target: InfoTarget }, { info: ModelInfo[][] }>('readInfo', input);
}
/** Atomically create or replace records. */
export async function setData(input: Batch<Credentials & { target: DataTarget; access: string[]; value: unknown }>): Promise<Result> {
  return batch<Credentials & { target: DataTarget; access: string[]; value: unknown }, object>('setData', input);
}
/** Atomically delete records the caller can modify. */
export async function deleteData(input: Batch<Credentials & { target: DataTarget }>): Promise<Result> {
  return batch<Credentials & { target: DataTarget }, object>('deleteData', input);
}
/** Read exact records; output groups follow input order. */
export async function getData(input: Batch<Credentials & { target: DataTarget }>) {
  return batch<Credentials & { target: DataTarget }, { data: DataEntry[][] }>('getData', input);
}
