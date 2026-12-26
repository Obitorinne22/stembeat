// Sign-in with Apple, Google or email + password (Supabase Auth), plus the public profile:
// first name (required), last name (optional), nickname (required, unique), bio, avatar.
// Without Supabase keys everything works locally so the app can be tried in Expo Go.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { localBytes } from './bytes';
import { logError } from './crashlog';
import { DOCS_VERSION } from './legal';
import { setPlan } from './pro';
import { syncPurchases } from './purchases';
import { supabase } from './supabase';
import { similarUsernames } from './usernames';
import { tr } from '@/lib/i18n';

WebBrowser.maybeCompleteAuthSession();

export const AUTH_DEMO = !supabase;

// In-memory access token for native audio sources that need synchronous header construction.
let currentToken: string | null = null;
export const getCurrentAccessToken = () => currentToken;

export type Profile = {
  firstName: string;
  lastName: string;
  username: string;
  bio: string;
  avatarUrl: string | null;
};

export type User = { id: string; email: string | null; provider: 'apple' | 'google' | 'email' | 'demo' };

type AuthState = {
  ready: boolean;
  user: User | null;
  profile: Profile | null;
  /** Name suggested by Apple/Google, used to prefill onboarding. */
  suggestedName: { first: string; last: string } | null;
  /** The current version of the documents is not accepted yet: the onboarding screen asks. */
  needsConsent: boolean;
};

export const useAuth = create<AuthState>()(
  persist(() => ({ ready: false, user: null, profile: null, suggestedName: null, needsConsent: false }) as AuthState, {
    name: 'stembeat-auth-v1',
    storage: createJSONStorage(() => AsyncStorage),
    // Real sessions live in Supabase's own storage. Who is signed in is remembered here too: without
    // a network an expired token cannot be refreshed, and the app must still open with its tracks.
    partialize: (s) => ({ user: s.user, profile: s.profile, needsConsent: s.needsConsent }),
  }),
);

export class AuthError extends Error {}

// ---------- validation (shared by sign-up, onboarding and profile edit) ----------

export const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;

export function normalizeUsername(v: string) {
  return v.trim().toLowerCase().replace(/^@/, '');
}

export function validateProfile(p: Pick<Profile, 'firstName' | 'username'>): string | null {
  if (!p.firstName.trim()) return tr('Напиши имя');
  if (!USERNAME_RE.test(p.username)) return tr('Ник: от 3 до 24 символов, латиница, цифры, точка или _');
  return null;
}

export function validateCredentials(email: string, password: string): string | null {
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) return tr('Проверь почту');
  if (password.length < 8) return tr('Пароль: минимум 8 символов');
  return null;
}

// ---------- session bootstrap ----------

export async function initAuth() {
  if (!supabase) {
    useAuth.setState({ ready: true });
    return;
  }
  // Never leave the app on a blank screen waiting for the network: after 6 s it opens with what
  // the phone remembers (the profile is kept on the phone) and catches up when the answer comes.
  const fallback = setTimeout(() => {
    if (!useAuth.getState().ready) useAuth.setState({ ready: true });
  }, 6000);
  try {
    // What the phone remembers first, so it cannot land on top of the server's answer.
    if (!useAuth.persist.hasHydrated()) {
      await new Promise<void>((resolve) => {
        const off = useAuth.persist.onFinishHydration(() => {
          off();
          resolve();
        });
      });
    }
    const { data, error } = await supabase.auth.getSession();
    // No network is not a sign-out: keep the remembered user. TOKEN_REFRESHED comes later.
    if (error && isAuthRetryableFetchError(error)) useAuth.setState({ ready: true });
    else await applySession(data.session);
  } catch (e) {
    logError(e, 'auth start');
    useAuth.setState({ ready: true });
  } finally {
    clearTimeout(fallback);
  }
  supabase.auth.onAuthStateChange((event, session) => {
    // INITIAL_SESSION repeats getSession above, and is also empty when only the network is missing.
    if (event === 'INITIAL_SESSION') return;
    applySession(session).catch((e) => logError(e, 'auth change'));
  });
}

type SupabaseSession = Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getSession']>>['data']['session'];

async function applySession(session: SupabaseSession) {
  currentToken = session?.access_token ?? null;
  if (!session) {
    useAuth.setState({ ready: true, user: null, profile: null });
    return;
  }
  const u = session.user;
  // Builds before 2026-12-25 had a guest mode with an anonymous session. Such a phone now counts as
  // signed out and sees the welcome screen; its tracks stay (lib/store.ts does not depend on the
  // account). The session itself is kept until a real sign-in replaces it: a split still running
  // for the guest can finish and be picked up.
  if (u.is_anonymous) {
    useAuth.setState({ ready: true, user: null, profile: null });
    return;
  }
  const provider = (u.app_metadata?.provider as User['provider']) ?? 'email';
  const meta = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  const full = meta.full_name ?? meta.name ?? '';
  const suggestedName = {
    first: meta.given_name ?? meta.first_name ?? full.split(' ')[0] ?? '',
    last: meta.family_name ?? meta.last_name ?? full.split(' ').slice(1).join(' '),
  };
  // A profile that could not be loaded (no network, the token refreshing on resume) is not «no
  // profile»: keep the one the phone has instead of sending the user back to onboarding / sign-in
  // (user report, 2026-11-28: «приходится перезаходить»).
  const [loaded, agreed] = await Promise.all([fetchProfile(u.id), fetchConsent(u.id, meta)]);
  const prev = useAuth.getState();
  const profile = loaded === undefined ? (prev.user?.id === u.id || !prev.user ? prev.profile : null) : loaded;
  useAuth.setState({
    ready: true,
    user: { id: u.id, email: u.email ?? null, provider },
    profile,
    suggestedName,
    // Could not ask (no network): do not lock anyone with a profile out of the app over it.
    needsConsent: agreed === undefined ? !profile || (prev.user?.id === u.id && prev.needsConsent) : !agreed,
  });
  // App Store subscription: tie it to the account and refresh Pro (no-op without RevenueCat's key).
  void syncPurchases(u.id);
}

/** Accepted the current documents? undefined when it could not be asked. */
async function fetchConsent(id: string, meta: Record<string, string | undefined>): Promise<boolean | undefined> {
  if (!supabase) return true;
  try {
    const { data, error } = await supabase
      .from('consents')
      .select('user_id')
      .eq('user_id', id)
      .eq('terms_version', DOCS_VERSION)
      .eq('consent_version', DOCS_VERSION)
      .maybeSingle();
    if (error) return undefined;
    if (data) return true;
    // Ticked on the e-mail sign-up form, before there was a session to save it with.
    if (meta.docs_version !== DOCS_VERSION) return false;
    await saveConsent();
    return true;
  } catch (e) {
    logError(e, 'consent check');
    return undefined;
  }
}

/** All three boxes are ticked (components/ConsentChecks): keep the version and the time in the database. */
export async function saveConsent() {
  if (supabase) {
    const { error } = await supabase.rpc('accept_documents', {
      terms_version: DOCS_VERSION,
      consent_version: DOCS_VERSION,
      public_profile: true,
    });
    if (error) throw new AuthError(tr('Не удалось сохранить согласие. Проверь интернет и попробуй ещё раз'));
  }
  useAuth.setState({ needsConsent: false });
}

/** The profile, null when the account has none yet, undefined when it could not be asked. */
async function fetchProfile(id: string): Promise<Profile | null | undefined> {
  if (!supabase) return null;
  let data;
  try {
    const res = await supabase
      .from('profiles')
      .select('first_name,last_name,username,bio,avatar_url')
      .eq('id', id)
      .maybeSingle();
    if (res.error) return undefined;
    data = res.data;
  } catch {
    return undefined;
  }
  if (!data) return null;
  void applyStaffPlan(id);
  return {
    firstName: data.first_name,
    lastName: data.last_name ?? '',
    username: data.username,
    bio: data.bio ?? '',
    avatarUrl: data.avatar_url,
  };
}

/**
 * Team accounts (developer, testers) get Pro for free: profiles.is_staff, set in the database.
 * Asked separately so a database without that column yet never breaks loading the profile.
 */
async function applyStaffPlan(id: string) {
  if (!supabase) return;
  const { data, error } = await supabase.from('profiles').select('is_staff').eq('id', id).maybeSingle();
  if (!error && data?.is_staff) setPlan('pro', true);
}

// ---------- email + password ----------

export async function signUpWithEmail(
  email: string,
  password: string,
  profile: Pick<Profile, 'firstName' | 'lastName' | 'username'>,
): Promise<{ needsConfirmation: boolean }> {
  const err = validateCredentials(email, password) ?? validateProfile(profile);
  if (err) throw new AuthError(err);

  if (!supabase) {
    useAuth.setState({
      user: { id: 'demo', email: email.trim(), provider: 'demo' },
      profile: { ...profile, bio: '', avatarUrl: null },
    });
    return { needsConfirmation: false };
  }

  if (!(await isUsernameFree(profile.username))) throw new AuthError(tr('Этот ник уже занят'));

  // Profile fields go into user metadata; a database trigger creates the profiles row from them
  // (works even when email confirmation is on and there is no session yet).
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { first_name: profile.firstName.trim(), last_name: profile.lastName.trim(), username: profile.username, docs_version: DOCS_VERSION },
      emailRedirectTo: redirectUri(),
    },
  });
  if (error) throw new AuthError(translate(error.message));
  // Supabase answers «ok» for an address that already has an account (so nobody can probe emails)
  // and sends no letter. It gives that away by returning a user with no identities.
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    throw new AuthError(tr('Эта почта уже зарегистрирована. Войди или нажми «Забыл пароль»'));
  }
  return { needsConfirmation: !data.session };
}

export async function signInWithEmail(email: string, password: string) {
  const err = validateCredentials(email, password);
  if (err) throw new AuthError(err);
  if (!supabase) {
    useAuth.setState({ user: { id: 'demo', email: email.trim(), provider: 'demo' } });
    return;
  }
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new AuthError(translate(error.message));
}

/**
 * One-time code by e-mail, no password: signs in, and creates the account when the address is new
 * (onboarding then asks for the name and nickname). The letter shows digits only when the Supabase
 * templates contain {{ .Token }}; with the stock template it holds a link, which works too.
 */
export async function sendEmailCode(email: string) {
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new AuthError(tr('Проверь почту: похоже, в адресе ошибка'));
  if (!supabase) return;
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: { shouldCreateUser: true, emailRedirectTo: redirectUri() },
  });
  if (error) throw new AuthError(translate(error.message));
}

/** The code from a sign-in letter or from a sign-up confirmation letter: opens the session. */
export async function verifyEmailCode(email: string, code: string) {
  if (!supabase) {
    useAuth.setState({ user: { id: 'demo', email: email.trim(), provider: 'demo' } });
    return;
  }
  const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'email' });
  if (error) throw new AuthError(translate(error.message));
}

/** Another letter for an account that was just created with a password and is not confirmed yet. */
export async function resendSignUpCode(email: string) {
  if (!supabase) return;
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: redirectUri() },
  });
  if (error) throw new AuthError(translate(error.message));
}

export async function resetPassword(email: string) {
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new AuthError(tr('Напиши почту, на которую регистрировался'));
  if (!supabase) return;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectUri() });
  if (error) throw new AuthError(translate(error.message));
}

// ---------- Apple ----------

export async function isAppleNativeAvailable() {
  // A build signed with a free Apple ID (Sideloadly) has no «Sign in with Apple» capability: the
  // native sheet would fail, so Apple sign-in goes through the web page there.
  if (Constants.expoConfig?.extra?.sideload) return false;
  return Platform.OS === 'ios' && (await AppleAuthentication.isAvailableAsync());
}

export async function signInWithApple() {
  if (!supabase) return demoSocial('apple');
  if (isSideloadBuild()) {
    throw new AuthError(tr('Вход через Apple заработает в версии из App Store. Пока войди через Google или по почте'));
  }
  if (!(await isAppleNativeAvailable())) {
    if (!(await providerEnabled('apple'))) throw new AuthError(tr('Вход через Apple ещё не включён. Пока войди по почте'));
    return signInWithOAuth('apple');
  }

  // Apple returns a hashed nonce in the token; Supabase checks it against the raw one.
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
    if (!cred.identityToken) throw new AuthError(tr('Apple не вернул токен'));
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken, nonce: rawNonce });
    if (error) throw new AuthError(translate(error.message));
    // Apple sends the name only on the very first sign-in: keep it for onboarding.
    if (cred.fullName?.givenName) {
      useAuth.setState({ suggestedName: { first: cred.fullName.givenName, last: cred.fullName.familyName ?? '' } });
    }
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
    throw e;
  }
}

// ---------- Google (and Apple on Android) via the browser ----------

export async function signInWithGoogle() {
  if (!supabase) return demoSocial('google');
  if (!(await providerEnabled('google'))) {
    throw new AuthError(tr('Вход через Google ещё не включён на сервере. Пока войди по почте'));
  }
  return signInWithOAuth('google');
}

/** Whether a sign-in provider is switched on in Supabase (so we never open a browser page with a raw error). */
export async function providerEnabled(provider: 'google' | 'apple'): Promise<boolean> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    const json = (await res.json()) as { external?: Record<string, boolean> };
    return !!json.external?.[provider];
  } catch {
    return true; // offline or odd answer: let the real sign-in report the problem
  }
}

/**
 * Whether to show «Продолжить с Apple» at all: Apple's own sheet on iOS, or the web page when the
 * provider is switched on in Supabase. A sideloaded build never can (no Apple Developer account).
 */
export async function appleSignInPossible(): Promise<boolean> {
  if (!supabase) return true; // demo
  if (isSideloadBuild()) return false;
  if (await isAppleNativeAvailable()) return true;
  return providerEnabled('apple');
}

/** A build installed with a free Apple ID (Sideloadly) cannot use «Sign in with Apple» at all. */
export const isSideloadBuild = () => !!Constants.expoConfig?.extra?.sideload;

async function signInWithOAuth(provider: 'google' | 'apple') {
  if (!supabase) return;
  const redirectTo = redirectUri();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw new AuthError(translate(error?.message ?? tr('Не удалось открыть вход')));
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return; // closed by the user
  const code = new URL(res.url).searchParams.get('code');
  if (!code) throw new AuthError(tr('Вход не завершён, попробуй ещё раз'));
  const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
  if (exErr) throw new AuthError(translate(exErr.message));
}

/** Opened from a link in an email (password reset, sign-up confirmation): turn its code into a session. */
export async function finishEmailLink(code: string): Promise<{ recovery: boolean }> {
  if (!supabase) return { recovery: false };
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // The same link opened twice, or on another phone: the session may already be there.
    const { data: s } = await supabase.auth.getSession();
    if (s.session) return { recovery: false };
    throw new AuthError(tr('Ссылка устарела или открыта не на этом телефоне. Запроси письмо ещё раз'));
  }
  // supabase-js returns redirectType at runtime ("recovery" for a password reset) but does not type it.
  return { recovery: (data as { redirectType?: string | null }).redirectType === 'recovery' };
}

export async function setNewPassword(password: string) {
  if (password.length < 8) throw new AuthError(tr('Пароль: минимум 8 символов'));
  if (!supabase) return;
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new AuthError(translate(error.message));
}

function redirectUri() {
  return makeRedirectUri({ scheme: 'stembeat', path: 'auth/callback' });
}

function demoSocial(provider: 'apple' | 'google') {
  useAuth.setState({
    user: { id: 'demo', email: null, provider: 'demo' },
    suggestedName: { first: provider === 'apple' ? tr('Илья') : '', last: '' },
  });
}

// ---------- profile ----------

export async function isUsernameFree(username: string): Promise<boolean> {
  if (!supabase) return true;
  const me = useAuth.getState().user?.id;
  const { data } = await supabase.from('profiles').select('id').eq('username', username).maybeSingle();
  return !data || data.id === me;
}

/** Which of these nicknames are taken (the database compares them whatever the case); null = could not ask. */
export async function takenUsernames(names: string[]): Promise<Set<string> | null> {
  if (!supabase) return new Set();
  try {
    const { data, error } = await supabase.from('profiles').select('username').in('username', names);
    if (error) return null;
    return new Set((data ?? []).map((p: { username: string }) => p.username.toLowerCase()));
  } catch {
    return null;
  }
}

/** Up to three free nicknames close to a taken one. */
export async function freeSimilarUsernames(name: string): Promise<string[]> {
  const offers = similarUsernames(name);
  const taken = await takenUsernames(offers);
  return taken ? offers.filter((x) => !taken.has(x)).slice(0, 3) : [];
}

/** Create or update the signed-in user's profile. */
export async function saveProfile(p: Profile) {
  const err = validateProfile(p);
  if (err) throw new AuthError(err);
  const clean: Profile = {
    firstName: p.firstName.trim(),
    lastName: p.lastName.trim(),
    username: normalizeUsername(p.username),
    bio: p.bio.trim(),
    avatarUrl: p.avatarUrl,
  };
  const user = useAuth.getState().user;
  if (!user) throw new AuthError(tr('Сначала войди'));

  if (supabase) {
    if (!(await isUsernameFree(clean.username))) throw new AuthError(tr('Этот ник уже занят'));
    const { error } = await supabase.from('profiles').upsert({
      id: user.id,
      first_name: clean.firstName,
      last_name: clean.lastName || null,
      username: clean.username,
      bio: clean.bio || null,
      avatar_url: clean.avatarUrl,
    });
    if (error) throw new AuthError(error.code === '23505' ? tr('Этот ник уже занят') : tr('Не удалось сохранить профиль'));
  }
  useAuth.setState({ profile: clean });
}

export async function signOut() {
  if (supabase) await supabase.auth.signOut();
  currentToken = null;
  useAuth.setState({ user: null, profile: null, suggestedName: null, needsConsent: false });
}

/**
 * «Выйти» on the onboarding screen. Someone who did not agree leaves no empty account behind. The
 * database is asked again first: an account that has a profile or a consent, or that could not be
 * checked (no network), is only signed out, never deleted.
 */
export async function leaveOnboarding() {
  const id = useAuth.getState().user?.id;
  if (supabase && id && (await fetchProfile(id)) === null && (await fetchConsent(id, {})) === false) {
    const { error } = await supabase.rpc('delete_my_account');
    if (error) logError(error, 'delete empty account');
  }
  await signOut();
}

/** Is there a session the processing server accepts? Asked BEFORE the user picks a file. */
export async function hasServerSession(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.auth.getSession();
    // Signed in but offline: the server check that follows explains it, not «Нужен аккаунт».
    if (error && isAuthRetryableFetchError(error)) return !!useAuth.getState().user;
    if (!data.session?.access_token) return false;
    currentToken = data.session.access_token;
    return true;
  } catch (e) {
    logError(e, 'session check');
    return false;
  }
}

function translate(msg: string) {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return tr('Неверная почта или пароль');
  if (m.includes('already registered')) return tr('Эта почта уже зарегистрирована. Войди или восстанови пароль');
  if (m.includes('same password') || m.includes('should be different')) return tr('Новый пароль совпадает со старым');
  if (m.includes('email not confirmed')) return tr('Почта не подтверждена. Нажми «Войти по коду из письма»');
  if (m.includes('expired') || m.includes('token')) return tr('Код неверный или устарел. Проверь цифры или запроси новый');
  // «For security purposes, you can only request this after 43 seconds.»
  const wait = m.match(/after (\d+) second/);
  if (wait) return tr('Новое письмо можно запросить через {0} с', { 0: wait[1] });
  if (m.includes('not authorized')) return tr('Письма на эту почту пока не отправляются. Попробуй другой способ входа');
  if (m.includes('network') || m.includes('fetch')) return tr('Нет связи с сервером. Проверь интернет и попробуй ещё раз');
  if (m.includes('password')) return tr('Пароль слишком простой');
  // Supabase's built-in mailer sends only a few letters an hour (and only to the project team) until
  // the project gets its own SMTP: say the letter could not go, not «too many attempts».
  if (m.includes('email rate limit') || m.includes('sending') || m.includes('smtp')) {
    return tr('Письмо сейчас не отправилось. Попробуй позже');
  }
  if (m.includes('rate limit')) return tr('Слишком много попыток, подожди минуту');
  return tr('Что-то пошло не так, попробуй ещё раз');
}

/** Upload a picked photo to the public «avatars» bucket and return its URL (local URI in demo mode). */
export async function uploadAvatar(localUri: string): Promise<string> {
  const user = useAuth.getState().user;
  if (!supabase || !user) return localUri;
  const body = await localBytes(localUri);
  const path = `${user.id}/avatar-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from('avatars').upload(path, body, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new AuthError(tr('Не удалось загрузить фото'));
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}
