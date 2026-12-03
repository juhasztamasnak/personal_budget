'use strict';
window.NoctisDB = (() => {
  let session = null, revision = null;
  const config = window.NOCTIS_CONFIG || {};
  function configured() {
    return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.url || '') &&
      /^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.publishableKey || '');
  }
  async function request(path, method = 'GET', body, token, prefer) {
    if (!configured()) throw new Error('A Supabase konfiguráció hiányzik.');
    const headers = {apikey: config.publishableKey, 'Content-Type': 'application/json'};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (prefer) headers.Prefer = prefer;
    const response = await fetch(config.url.replace(/\/$/, '') + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store', credentials: 'omit', redirect: 'error'
    });
    if (!response.ok) {
      const error = new Error('A kiszolgáló nem tudta teljesíteni a kérést (' + response.status + ').');
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }
  function accept(data) {
    if (!data?.access_token || !data?.refresh_token || !data?.user?.id) throw new Error('Érvénytelen munkamenet.');
    session = {token: data.access_token, refresh: data.refresh_token, id: data.user.id,
      expires: Date.now() + Number(data.expires_in || 3600) * 1000};
  }
  async function login(email, password) {
    session = null; revision = null;
    accept(await request('/auth/v1/token?grant_type=password', 'POST', {email,password}));
  }
  async function token() {
    if (!session) throw new Error('Jelentkezz be újra.');
    if (Date.now() >= session.expires - 60000) {
      try { accept(await request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh})); }
      catch (e) { session = null; revision = null; throw new Error('A munkamenet megújítása sikertelen. Jelentkezz be újra.'); }
    }
    return session.token;
  }
  const route = '/rest/v1/budget_state';
  async function load() {
    const access = await token();
    const rows = await request(route+'?user_id=eq.'+encodeURIComponent(session.id)+'&select=payload,revision','GET',undefined,access);
    revision = rows.length ? rows[0].revision : null;
    return rows.length ? rows[0].payload : {transactions:[],assets:[]};
  }
  async function save(payload) {
    const access = await token();
    let rows;
    try {
      if (revision === null) {
        rows = await request(route+'?select=revision','POST',{user_id:session.id,payload,revision:0},access,'return=representation');
      } else {
        rows = await request(route+'?user_id=eq.'+encodeURIComponent(session.id)+'&revision=eq.'+revision+'&select=revision','PATCH',{payload,revision:revision+1},access,'return=representation');
      }
    } catch (e) {
      if (e.status === 409) throw new Error('Másik eszközön változtak az adatok. Frissíts, majd próbáld újra.');
      throw e;
    }
    if (rows?.length !== 1) throw new Error('Másik eszközön változtak az adatok. Frissíts, majd próbáld újra.');
    revision = rows[0].revision;
  }
  async function logout() {
    const access = session?.token;
    session = null; revision = null;
    if (access) {
      try { await request('/auth/v1/logout?scope=local','POST',undefined,access); } catch (_) {}
    }
  }
  return Object.freeze({configured,login,load,save,logout});
})();
