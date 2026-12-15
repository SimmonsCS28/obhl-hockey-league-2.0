(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = $('app'),
    notice = $('notice');
  let personas = [],
    state = null,
    active = 'attendance',
    busy = false,
    switching = false,
    lastEvent = '';
  let side = 'home',
    refreshId = 0,
    forfeit = null;
  const requestedInbox = new URLSearchParams(location.search).get('inbox');
  let entryInbox = ['player', 'goalie'].includes(requestedInbox)
    ? requestedInbox
    : null;
  if (entryInbox) active = entryInbox;
  const h = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  const roles = {
    coordinator: 'Coordinator',
    'home-gm': 'Home GM',
    'away-gm': 'Away GM',
    goalie: 'Assigned goalie',
    sub: 'Substitute',
    skater: 'Roster skater',
  };
  const titles = {
    attendance: 'Attendance',
    player: 'Skater invitations',
    goalie: 'Goalie coverage',
  };
  const statuses = {
    idle: 'No request',
    waiting: 'Awaiting review',
    offering: 'Offer pending',
    filled: 'Replacement confirmed',
    exhausted: 'No candidates remain',
    closed: 'Closed',
  };
  function pretty(v) {
    return roles[v] || String(v ?? '').replace(/[-_]/g, ' ');
  }
  function stamp(v) {
    if (!v) return 'Not set';
    const d = new Date(v);
    return Number.isFinite(d.getTime())
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'America/Chicago',
          timeZoneName: 'short',
        }).format(d)
      : String(v);
  }
  function like(status) {
    return status === 'filled'
      ? 'good'
      : ['waiting', 'offering'].includes(status)
        ? 'warn'
        : ['exhausted', 'closed'].includes(status)
          ? 'bad'
          : '';
  }
  function pill(status) {
    return (
      '<span class="pill ' +
      like(status) +
      '">' +
      h(statuses[status] || pretty(status)) +
      '</span>'
    );
  }
  function message(text, error = false) {
    notice.className = text ? 'notice' + (error ? ' error' : '') : '';
    notice.textContent = text || '';
  }
  function btn(text, action, cls = '', extra = '') {
    return (
      '<button type="button" class="btn ' +
      cls +
      '" data-act="' +
      h(action) +
      '" ' +
      extra +
      (busy ? ' disabled' : '') +
      '>' +
      h(text) +
      '</button>'
    );
  }
  function facts(rows) {
    return (
      '<dl class="facts">' +
      rows
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(
          ([k, v]) => '<div><dt>' + h(k) + '</dt><dd>' + h(v) + '</dd></div>',
        )
        .join('') +
      '</dl>'
    );
  }
  async function api(path, body) {
    const opts = {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'application/json' },
    };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.headers['X-OBHL-Demo'] = '1';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch('/api/' + path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        typeof data.error === 'string'
          ? data.error
          : typeof data.message === 'string'
            ? data.message
            : 'Request failed (' + res.status + ').',
      );
      err.status = res.status;
      throw err;
    }
    return data;
  }
  function loginPanel() {
    const selected = state?.me?.id || 'h7';
    return (
      '<section class="panel login"><p class="label">Demo session</p><h2>' +
      (state ? 'Switch local account' : 'Choose a local account') +
      '</h2><p class="sub">' +
      (entryInbox
        ? 'Sign in as the intended recipient to view your offer. No link grants access. '
        : '') +
      'Choose a fictional league member to review their game day.</p>' +
      '<form id="login" class="fields"><label class="field">Fictional account<select name="persona" required>' +
      personas
        .map(
          (p) =>
            '<option value="' +
            h(p.id) +
            '" ' +
            (p.id === selected ? 'selected' : '') +
            '>' +
            h(p.name) +
            ' · ' +
            h(pretty(p.role)) +
            '</option>',
        )
        .join('') +
      '</select></label>' +
      '<div class="actions"><button class="btn primary" type="submit" ' +
      (busy || !personas.length ? 'disabled' : '') +
      '>' +
      (state ? 'Switch account' : 'Enter workspace') +
      '</button>' +
      (state ? btn('Keep current account', 'keep') : '') +
      '</div></form></section>'
    );
  }
  const rsvpNames = {
    going: 'Going',
    out: 'Out',
    'no-reply': 'No reply',
  };
  const staff = () =>
    ['coordinator', 'home-gm', 'away-gm'].includes(state.me.role);
  const gmSide = () =>
    ({ 'home-gm': 'home', 'away-gm': 'away' })[state.me.role] || null;
  const teamBy = (id) =>
    (state.attendance?.teams || []).find((t) => t.id === id);
  const playerW = (s = side) =>
    state.playersByTeam?.[s] || state.workflows.player;
  const outcome = () => state.game.outcome;
  function initials(name) {
    return String(name).split(/ +/).map((part) => part[0]).slice(0, 2).join('');
  }

  function accountControl() {
    if (!state) return '';
    return `<div id="who" class="obi-user-pill"><span class="obi-pill-id is-active"><span class="obi-pill-avatar">${h(initials(state.me.name))}</span>
      <span class="obi-pill-name"><span class="obi-pill-first">${h(state.me.name)}</span>
      <span class="obi-pill-team">${h(pretty(state.me.role))}</span></span></span>
      <button type="button" class="obi-pill-link" data-act="switch" aria-label="Change account">Change account</button></div>`;
  }

  function renderShell() {
    const role = state?.me.role;
    const coordinator = role === 'coordinator';
    const header = $('chrome');
    const banner = $('banner');
    $('shell').className = coordinator ? 'cc-page' : 'obi-public-layout';
    $('main').className = coordinator ? 'cc-content' : 'obi-container public-game';
    const prefix = coordinator ? 'cc' : 'obi';
    const account = accountControl();
    const menu = coordinator ? account : state ? `<button type="button" class="obi-burger" aria-label="Menu" aria-expanded="false" aria-controls="account-menu" data-act="menu"><span></span><span></span><span></span></button>
      <nav id="account-menu" aria-label="Account" class="obi-nav" data-open="false">${account}</nav>` : '';
    header.innerHTML = `<header class="${prefix}-header"><div class="${prefix}-header-inner">
      <div class="${coordinator ? 'cc-header-brand' : 'obi-brand'}">
      <img src="/site/assets/images/buzzard-logo.png" alt="OBHL" class="${coordinator ? 'cc-header-logo' : 'obi-brand-logo'}">
      <span class="${coordinator ? 'cc-header-wordmark' : 'obi-wordmark'}"><span class="${prefix}-wordmark-top">OLD BUZZARD</span>
      <span class="${prefix}-wordmark-sub">HOCKEY LEAGUE</span></span></div>${menu}</div></header>`;
    if (coordinator) {
      banner.innerHTML = `<section class="cc-banner"><img class="cc-banner-bg" src="/site/assets/images/buzzard-banner.png" alt="">
        <div class="cc-banner-overlay"></div><div class="cc-banner-inner"><div class="cc-banner-eyebrow">
        <span class="cc-banner-badge">Gated · Coordinator</span><span class="cc-banner-label">Assignment Console</span>
        </div><h1 class="cc-banner-title">Coordinator Console</h1></div></section>`;
    } else if (state && !switching) {
      const t = teamBy(state.attendance?.meTeam || gmSide());
      banner.innerHTML = `<section class="dash-banner"><span class="dash-avatar">${h(initials(state.me.name))}</span>
        <div class="dash-banner-id"><div class="dash-eyebrow">Welcome back</div><h1 class="dash-name">${h(state.me.name)}</h1>
        <div class="dash-meta">${h(t?.name || pretty(role))}</div></div></section>`;
    } else {
      banner.innerHTML = '';
    }
  }

  function tabs() {
    if (state.me.role === 'skater') return '<nav class="dash-subnav" aria-label="Dashboard"><div class="dash-subnav-inner"><a href="#my-week" class="dash-subnav-link">My Week</a></div></nav>';
    const keys = staff() ? ['attendance', 'player', 'goalie'] : state.me.role === 'goalie' ? ['goalie'] : ['player', 'goalie'];
    if (keys.length === 1) return '';
    const coordinator = state.me.role === 'coordinator';
    const buttons = keys.map((key) => {
      const selected = active === key;
      return `<button type="button" class="${coordinator ? 'cc-role-tab' : 'dash-subnav-link'} ${selected ? 'is-active' : ''}" data-tab="${key}" aria-pressed="${selected}">${h(titles[key])}</button>`;
    }).join('');
    return `<nav aria-label="Game night views" class="tabs ${coordinator ? 'cc-tabs-bar' : 'dash-subnav'}"><div class="${coordinator ? 'cc-tabs-inner' : 'dash-subnav-inner'}">${buttons}</div></nav>`;
  }

  function matchup(g) {
    return `<span class="dash-team-chip"><i class="dash-team-dot away-dot"></i>${h(g.away)}</span>
      <span class="dash-vs">vs</span><span class="dash-team-chip"><i class="dash-team-dot home-dot"></i>${h(g.home)}</span>`;
  }

  function gameRibbon(g) {
    return `<section class="game-ribbon"><div class="dash-matchup">${matchup(g)}</div>
      <p class="dash-when">${h(stamp(g.start))} · ${h(g.rink)} · ${h(g.league)} League</p></section>`;
  }

  function member(g) {
    const team = teamBy(state.attendance?.meTeam);
    const value = state.attendance?.myResponse || 'no-reply';
    if (!team) return '<p class="dash-empty">No upcoming games scheduled.</p>';
    const closed = Date.parse(state.now) >= Date.parse(g.cutoff);
    const choices = ['going', 'out'].map((k) => btn(
      rsvpNames[k], 'attendance', value === k || (value === 'no-reply' && k === 'going') ? 'primary' : '',
      `data-response="${k}" aria-pressed="${k === value}" ${closed ? 'disabled' : ''}`,
    )).join('');
    return `<section class="dash-card member-game" id="my-week"><h2 class="dash-card-title">Your Next Game</h2>
      <div class="dash-matchup">${matchup(g)}</div><div class="dash-when">${h(stamp(g.start))} · ${h(g.rink)}</div>
      <div class="rsvp-block"><h3 class="dash-zone-title">${closed ? 'Attendance closed' : 'Your attendance'}</h3>
      <div class="rsvp-actions actions">${choices}</div>
      <p id="rsvp-saved" class="rsvp-saved" role="status">${h(value === 'no-reply' ? 'No reply' : 'Saved · ' + rsvpNames[value])}</p></div></section>`;
  }
  function countText(t) {
    const n = t.skatingCount,
      short = Math.max(0, 7 - n);
    return (
      '<div class="hero-count"><b>' +
      h(n) +
      (t.subCount ? ' skating' : ' going') +
      '</b> · <span class="' +
      (short ? 'behind' : '') +
      '">' +
      (short ? short + ' short' : 'minimum met') +
      '</span></div>'
    );
  }
  function attTeam(t, withNames) {
    const roster = t.roster || [];
    const rows = roster.map((person) => `<div role="row" class="gm-roster-row roster-row">
      <span role="cell" class="gm-col-player">${h(person.name)}</span>
      <span role="cell" class="reply ${h(person.response)}">${h(rsvpNames[person.response] || 'No reply')}</span></div>`).join('');
    return `<section class="panel att-team"><div class="panel-head"><div>
      <p class="obi-gmname-caption">${h(t.id)} team</p><h3 class="obi-gmname-value">${h(t.name)}</h3></div>${countText(t)}</div>
      <div class="counts"><span>${h(t.going)} going</span><span>${h(t.out)} out</span><span>${h(t.noReply)} no reply</span>
        ${t.subCount ? `<span>${h(t.subCount)} game sub${t.subCount === 1 ? '' : 's'}</span>` : ''}</div>
      ${withNames && rows ? `<div class="gm-roster roster-lines" role="table" aria-label="${h(t.name)} attendance"><div class="gm-roster-head" role="row"><span class="gm-col-player" role="columnheader">Player</span><span role="columnheader">Attendance</span></div>${rows}</div>` : ''}
      </section>`;
  }

  function gmBoard(g) {
    const teams = state.attendance?.teams || [];
    return gameRibbon(g) + gameResult() +
      '<div class="attendance-grid">' + teams.map((t) => attTeam(t, true)).join('') + '</div>' +
      (gmSide() ? '<div class="actions">' + btn('Review skater invitations', 'to-player', 'primary') + '</div>' : '');
  }
  function mail(w) {
    const letters = (state.inbox || []).filter((i) => i.kind === active);
    if (!letters.length)
      return !staff() && state.me.role === 'sub'
        ? '<section class="panel"><p class="label">Private inbox</p><h2>Your inbox</h2><p class="sub">No invitations for this account in this view.</p></section>'
        : '';
    return (
      '<section id="inbox" class="panel"><div class="panel-head"><div><p class="label">Private to this account</p><h2>Your inbox</h2></div></div><div class="stack">' +
      letters
        .map((i) => {
          const p = active === 'player',
            origin = teamBy(i.team)?.name || '',
            allowed = new Set((p ? playerW(i.team || side) : w)?.actions || []);
          let buttons = '';
          if (i.offerId) {
            const extra =
              'data-offer="' +
              h(i.offerId) +
              '"' +
              (p ? ' data-side="' + h(i.team) + '"' : '');
            if (p && i.type === 'interest') {
              if (allowed.has('interested') && ['active', 'passed'].includes(i.status))
                buttons += btn(
                  'I’m interested',
                  'interested',
                  'primary',
                  extra,
                );
              if (allowed.has('pass') && ['active', 'interested'].includes(i.status))
                buttons += btn(i.status === 'interested' ? 'Withdraw interest' : 'Pass on invitation', 'pass', '', extra);
            } else if (i.status === 'active') {
              if (allowed.has('accept'))
                buttons += btn('Accept this offer', 'accept', 'primary', extra);
              if (allowed.has('pass'))
                buttons += btn('Pass on offer', 'pass', '', extra);
            }
          }
          if (p && i.type === 'approval' && staff() && !outcome())
            buttons += btn(
              'Review interest',
              'review-interest',
              'small',
              'data-side="' + h(i.team) + '"',
            );
          if (
            /^\/api\/mail\/[a-zA-Z0-9_.-]+\.eml$/.test(String(i.download || ''))
          )
            buttons +=
              '<a class="mail-link" href="' +
              h(i.download) +
              '" download>Download local email sample</a>';
          return (
            '<article class="card"><div class="line"><h3>' +
            h(i.subject) +
            '</h3><span class="pill">' +
            h(pretty(i.status)) +
            '</span></div><p class="sub">' +
            h(i.body) +
            '</p>' +
            (p && i.type === 'interest'
              ? '<p class="tagline">' +
                (origin ? h(origin) + ' · ' : '') +
                'Raising your hand does not reserve a place.</p>'
              : '') +
            (buttons ? '<div class="actions">' + buttons + '</div>' : '') +
            '</article>'
          );
        })
        .join('') +
      '</div></section>'
    );
  }
  function goalie(w, g) {
    const allow = new Set(w.actions || []),
      list = w.candidates || [],
      title =
        {
          idle: 'Open goalie coverage',
          waiting: 'Waiting for an eligible goalie',
          offering: w.offeredTo
            ? 'Waiting on ' + w.offeredTo
            : 'Waiting for a response',
          filled: w.filledBy
            ? w.filledBy + ' is covering this game'
            : 'Replacement confirmed',
          exhausted: 'No eligible goalie remains',
          closed: 'This request is closed',
        }[w.status] || 'Goalie coverage';
    const desc =
      {
        idle: 'Report the missing goalie to start the automatic offer sequence.',
        offering:
          'One candidate has the current offer. A pass or expiry moves the server to the next eligible goalie.',
        filled: 'The accepted replacement applies to this game only.',
        exhausted: 'Review the activity before arranging coverage separately.',
      }[w.status] || '';
    const summary =
      '<section class="panel"><div class="panel-head"><div><p class="label">Current step</p><h2>' +
      h(title) +
      '</h2></div>' +
      pill(w.status) +
      '</div><p class="sub">' +
      h(desc) +
      '</p>' +
      (allow.has('open')
        ? '<div class="actions">' +
          btn('Open goalie coverage', 'open', 'primary') +
          '</div>'
        : '') +
      (w.preview
        ? '<div class="preview"><p class="label">Local offer preview</p><h3>' +
          h(w.preview.subject) +
          '</h3><p>' +
          h(w.preview.body) +
          '</p></div>'
        : '') +
      (w.status === 'offering' && w.expiresAt
        ? '<p class="hint section-note">Offer expires ' +
          h(stamp(w.expiresAt)) +
          '.</p>'
        : '') +
      '</section>';
    const candidates = list.length
      ? '<section class="panel" id="pool"><p class="label">Eligible pool</p><h2>Ranked goalies</h2><p class="sub">Closest rating first across leagues. Target rating ' +
        h(w.targetRating) +
        '.</p><div class="stack list-top">' +
        list
          .map(
            (c, i) =>
              '<article class="candidate"><div class="candidate-header"><span class="rank">' +
              (i + 1) +
              '</span><div><h3>' +
              h(c.name) +
              '</h3><p class="sub">' +
              h(c.league) +
              ' League · Rating ' +
              h(c.rating) +
              ' · Rating gap ' +
              h(Math.abs(c.rating - w.targetRating)) +
              '</p></div></div></article>',
          )
          .join('') +
        '</div></section>'
      : '';
    const box = mail(w),
      inboxFirst = state.me.role === 'sub';
    return (
      gameRibbon(g) +
      '<div class="layout"><div>' +
      (inboxFirst ? box : '') +
      summary +
      candidates +
      (inboxFirst ? '' : box) +
      history(w) +
      '</div><aside><section class="panel"><p class="label">Game assignment</p><h2>Goalie coverage</h2>' +
      facts([
        ['Requesting team', w.requestingTeam],
        ['Assigned goalie', g.assignedGoalie || 'Open'],
        ['Position', w.position],
        ['Target rating', w.targetRating],
        ['Cutoff', stamp(g.cutoff)],
      ]) +
      '</section>' +
      cancelControl(w) +
      '</aside></div>'
    );
  }
  function cancelControl(w) {
    return (w.actions || []).includes('cancel')
      ? '<section class="panel"><p class="label">Request controls</p><h3>Close this request</h3><div class="actions">' +
          btn('Review cancellation', 'confirm-cancel', 'danger') +
          '</div></section>'
      : '';
  }
  function gameResult() {
    const o = outcome();
    if (!o) return '';
    const appearance = (state.game.singleGameSubstitutes || []).find(
      (v) => v.status === 'forfeitAppearance' && v.team === o.loser,
    );
    return (
      '<section class="warning"><p class="label">Recorded local game result</p><h3>' +
      h(o.loser) +
      ' lose by forfeit</h3><p>' +
      h(o.winner) +
      ' win' +
      (o.score ? ' ' + h(o.score) : '') +
      '. ' +
      h(appearance?.name || 'The volunteer') +
      ' is listed as a forfeit appearance for ' +
      h(o.loser) +
      '.</p></section>'
    );
  }
  function voter(c, side) {
    const value =
        c[side + 'Decision'] || (c[side + 'Approved'] ? 'approved' : 'pending'),
      team = teamBy(side);
    return (
      '<span class="side ' +
      (value === 'approved'
        ? 'approved'
        : value === 'denied'
          ? 'denied'
          : 'pending') +
      '">' +
      h(team?.name || side) +
      ' · ' +
      h(pretty(value)) +
      '</span>'
    );
  }
  function playerCard(c, w) {
    const can = new Set(w.actions || []),
      t = teamBy(side) || {},
      me = gmSide(),
      mine = c[(me || 'home') + 'Decision'] || 'pending',
      want = c.interest === 'interested',
      under = t.skatingCount < 7;
    const extra = 'data-person="' + h(c.id) + '" data-side="' + h(side) + '"';
    const vote = want && c.eligible !== false && me && mine === 'pending';
    const commit =
      want &&
      c.eligible !== false &&
      under &&
      me === side &&
      can.has('forfeit-preview');
    const p =
      {
        filled: 'Approved for this game',
        forfeitAppearance: 'Fielded under forfeit',
        invited: 'Invited',
        interested: 'Interested',
        passed: 'Passed',
      }[c.interest] || pretty(c.interest || 'Eligible');
    return (
      '<article class="candidate"><div class="line"><div><h3>' +
      h(c.name) +
      '</h3><p class="sub">' +
      h(c.league) +
      ' League · Rating ' +
      h(c.rating) +
      ' · ' +
      h(w.position) +
      '</p></div><span class="pill ' +
      (want || c.interest === 'filled' ? 'good' : '') +
      '">' +
      h(p) +
      '</span></div>' +
      (want || ['filled', 'forfeitAppearance'].includes(c.interest)
        ? '<div class="chips">' + voter(c, 'home') + voter(c, 'away') + '</div>'
        : '') +
      (vote || commit
        ? '<div class="vote-row">' +
          (vote && under && can.has('approve')
            ? btn('Approve ' + c.name, 'approve', 'primary', extra)
            : '') +
          (vote && can.has('deny')
            ? btn('Deny ' + c.name, 'deny', '', extra)
            : '') +
          (commit
            ? btn('Review forfeit option', 'forfeit-preview', 'danger', extra)
            : '') +
          '</div>'
        : '') +
      '</article>'
    );
  }
  function previewForfeit() {
    const f = forfeit;
    if (!f) return '';
    const c = (playerW(side).candidates || []).find(
        (c) => c.id === f.candidateId,
      ),
      name = c?.name || f.candidateId;
    return (
      '<section role="region" aria-labelledby="forfeit-title" tabindex="-1" class="warning focus-message" id="forfeit-box"><p class="label">Confirm game forfeit · Game ' +
      h(state.game.id) +
      '</p><h3 id="forfeit-title">Field ' +
      h(name) +
      ' and forfeit this game?</h3><p>' +
      h(f.message) +
      '</p><p><strong>' +
      h(f.loser) +
      ' take the loss. ' +
      h(f.winner) +
      ' win.</strong> Cancelling leaves the current game result unchanged.</p><div class="actions">' +
      btn('Cancel and keep game result', 'keep-result', 'primary') +
      btn(
        'Field ' + name + ' and forfeit',
        'field-forfeit',
        'danger',
        'data-person="' + h(f.candidateId) + '" data-side="' + h(side) + '"',
      ) +
      '</div></section>'
    );
  }
  function player(g) {
    const w = playerW(),
      can = new Set(w.actions || []),
      t = teamBy(side) || {},
      list = w.candidates || [],
      sub = state.me.role === 'sub';
    if (sub) return gameRibbon(g) + mail(w) + gameResult();
    const select = `<div class="selector"><label class="obi-gmname-caption" for="requesting-team">Requesting team</label>
      <select class="obi-season-select" id="requesting-team">${(state.attendance?.teams || []).map((team) =>
        `<option value="${h(team.id)}" ${side === team.id ? 'selected' : ''}>${h(team.name)}</option>`,
      ).join('')}</select></div>`;
    const terminal = ['filled', 'closed', 'forfeit', 'forfeited'].includes(
      w.status,
    );
    const headline =
      w.status === 'filled'
        ? ((w.candidates || [])
            .filter((c) => c.interest === 'filled')
            .map((c) => c.name)
            .join(', ') || 'Volunteer') + ' approved for this game'
        : outcome()
          ? 'Game result recorded'
          : w.status === 'idle'
            ? 'Invite matching skaters'
            : w.status === 'closed'
              ? 'Invitations closed'
              : 'Review volunteer interest';
    const info = outcome()
      ? 'The local game result is recorded. No further skater placements can be made for this game.'
      : w.status === 'idle'
        ? 'Invite available skaters in this position with the exact target rating. Matching players from the same, higher and lower leagues can respond.'
        : w.status === 'filled'
          ? 'Both game GMs approved the named volunteer. This appearance applies only to this game.'
          : 'Interested volunteers appear here. Both game GMs must approve while fewer than seven skaters are attending.';
    const summary =
      '<section class="panel"><p class="label">' +
      h(t.name) +
      ' · Skater invitations</p><h2>' +
      h(headline) +
      '</h2><p class="sub section-note">' +
      h(info) +
      '</p>' +
      (can.has('open')
        ? '<div class="actions">' +
          btn('Invite matching skaters', 'open', 'primary') +
          '</div>'
        : '') +
      (!terminal && t.skatingCount >= 7
        ? '<p class="callout section-note">Seven skaters are attending. Approval and forfeit placement are unavailable.</p>'
        : '') +
      '</section>';
    const ordered = [...list].sort(
      (a, b) =>
        Number(b.interest === 'interested') -
        Number(a.interest === 'interested'),
    );
    const pool = list.length
      ? '<section class="panel" id="pool" tabindex="-1"><div class="panel-head"><div><p class="label">Interest and decisions</p><h2>Matching skaters</h2></div><span class="pill">' +
        list.filter((c) => c.interest === 'interested').length +
        ' interested</span></div><div class="stack">' +
        ordered.map((c) => playerCard(c, w)).join('') +
        '</div></section>'
      : '';
    return (
      gameRibbon(g) +
      select +
      gameResult() +
      previewForfeit() +
      '<div class="layout"><div>' +
      summary +
      pool +
      mail(w) +
      history(w) +
      '</div><aside>' +
      attTeam(t, false) +
      '<section class="panel"><p class="label">Eligibility</p><h3>For this game</h3>' +
      facts([
        ['Position', w.position],
        ['Exact rating', w.targetRating],
        ['Requesting team', t.name],
        ['Cutoff', stamp(g.cutoff)],
      ]) +
      '</section>' +
      cancelControl(w) +
      '</aside></div>'
    );
  }

  function history(w) {
    const items = w.history || [];
    return (
      '<section class="panel"><p class="label">Case record</p><h2>Activity</h2><div class="stack list-top">' +
      (items.length
        ? items
            .slice()
            .reverse()
            .map(
              (item) =>
                '<div class="event">' +
                h(
                  typeof item === 'string'
                    ? item
                    : item.message || item.event || '',
                ) +
                '</div>',
            )
            .join('')
        : '<p class="empty">No activity for this request yet.</p>') +
      '</div></section>'
    );
  }
  function setLanding(s) {
    side =
      { 'home-gm': 'home', 'away-gm': 'away' }[s.me.role] ||
      s.attendance?.meTeam ||
      'home';
    if (s.me.role === 'skater') active = 'attendance';
    else if (entryInbox) active = entryInbox;
    else if (['home-gm', 'away-gm'].includes(s.me.role)) active = 'attendance';
    else if (s.me.role === 'sub')
      active =
        (s.inbox || []).find((i) => i.status === 'active')?.kind ||
        (s.inbox || [])[0]?.kind ||
        'player';
    else active = 'goalie';
    entryInbox = null;
  }
  function render() {
    renderShell();
    const memberView = state?.me.role === 'skater';
    if (!state || switching) {
      app.innerHTML = loginPanel();
      return;
    }
    const g = state.game;
    app.innerHTML =
      tabs() +
      (gmSide() ? '<div class="dash-team-editor"><div class="gm-team-head"><h2 class="gm-team-title">Team Management</h2></div></div>' : '') +
      (memberView
        ? member(g)
        : active === 'attendance'
          ? gmBoard(g)
          : active === 'player'
            ? player(g)
            : goalie(state.workflows.goalie, g)) +
      (memberView
        ? ''
        : '<div class="actions"><span class="hint">Updated ' +
          h(stamp(state.now)) +
          '</span>' +
          btn('Refresh status', 'refresh', 'small') +
          '</div>');
  }
  function stateKey(s) {
    return JSON.stringify([
      s.me,
      s.game,
      s.attendance,
      s.workflows,
      s.playersByTeam,
      s.inbox,
      Date.parse(s.now) >= Date.parse(s.game.cutoff),
    ]);
  }
  async function sync(quiet = false) {
    if (busy || switching) return;
    const seq = ++refreshId;
    try {
      const s = await api('state');
      if (busy || switching || seq !== refreshId) return;
      const key = stateKey(s);
      if (!state || state.me.id !== s.me.id) {
        forfeit = null;
        setLanding(s);
      }
      if (key !== lastEvent || !quiet) {
        state = s;
        lastEvent = key;
        render();
      }
    } catch (e) {
      if (seq !== refreshId || busy || switching) return;
      if (e.status === 401) {
        state = null;
        render();
      } else if (!quiet) message(e.message, true);
    }
  }
  document.addEventListener('change', (event) => {
    if (busy || event.target.id !== 'requesting-team') return;
    side = event.target.value;
    forfeit = null;
    message('');
    render();
    $('requesting-team')?.focus();
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act],button[data-tab]');
    if (!b || busy) return;
    if (b.dataset.tab) {
      active = b.dataset.tab;
      forfeit = null;
      message('');
      render();
      return;
    }
    const a = b.dataset.act;
    if (a === 'menu') {
      const menu = $('account-menu');
      const opened = menu.dataset.open !== 'true';
      menu.dataset.open = String(opened);
      b.setAttribute('aria-expanded', String(opened));
      if (opened) menu.querySelector('button')?.focus();
      return;
    }
    if (a === 'switch' || a === 'keep') {
      switching = a === 'switch';
      forfeit = null;
      refreshId++;
      message('');
      render();
      if (switching) app.querySelector('select')?.focus();
      return;
    }
    if (a === 'refresh') {
      await sync();
      return;
    }
    if (a === 'to-player' || a === 'pick-side' || a === 'review-interest') {
      active = 'player';
      side = b.dataset.side || gmSide() || side;
      forfeit = null;
      message('');
      render();
      if (a === 'review-interest') $('pool')?.focus();
      return;
    }
    if (a === 'keep-result') {
      forfeit = null;
      message('Cancelled. The game result is unchanged.');
      render();
      return;
    }
    if (a === 'confirm-cancel') {
      b.outerHTML =
        btn('Confirm cancellation', 'cancel', 'danger') +
        btn('Keep request open', 'keep-open', 'small');
      return;
    }
    if (a === 'keep-open') {
      render();
      return;
    }
    const payload = {
      action: a,
      kind: active === 'goalie' ? 'goalie' : 'player',
    };
    if (a === 'attendance') payload.response = b.dataset.response;
    else if (payload.kind === 'player') payload.team = b.dataset.side || side;
    if (b.dataset.person) payload.candidateIds = [b.dataset.person];
    if (b.dataset.offer) payload.offerId = b.dataset.offer;
    if (a === 'field-forfeit' && forfeit) payload.confirmation = forfeit.token;
    await submit('action', payload);
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'login') return;
    e.preventDefault();
    if (busy) return;
    await submit('login', { persona: new FormData(e.target).get('persona') });
  });
  async function submit(endpoint, payload) {
    if (busy) return;
    busy = true;
    refreshId++;
    document
      .querySelectorAll('button,input,select')
      .forEach((el) => (el.disabled = true));
    let success = false;
    try {
      const next = await api(endpoint, payload);
      state = next;
      switching = false;
      forfeit = null;
      success = true;
      if (endpoint === 'login') {
        setLanding(next);
        message('');
      } else if (payload.action === 'forfeit-preview') {
        forfeit = next.forfeitPreview;
        message('');
      } else {
        const notices = {
          open:
            payload.kind === 'goalie'
              ? 'Goalie coverage opened.'
              : 'Matching skaters invited.',
          approve: 'Approval saved.',
          deny: 'Denial saved. The game result is unchanged.',
          cancel: 'Request closed.',
          accept: 'Offer accepted for this game.',
          pass: 'Response saved.',
          interested: 'Interest sent to the game GMs.',
          attendance: 'Attendance saved.',
          'field-forfeit': 'Forfeit recorded for this game.',
        };
        message(
          payload.action === 'attendance'
            ? ''
            : notices[payload.action] || 'Saved.',
        );
      }
    } catch (e) {
      forfeit = null;
      message(e.message, true);
    } finally {
      busy = false;
      lastEvent = state ? stateKey(state) : '';
      render();
      if (forfeit) $('forfeit-box')?.focus();
      else if (payload.action === 'attendance')
        document.querySelector('.rsvp-actions [aria-pressed=true]')?.focus();
    }
    if (!success && endpoint === 'action') await sync(true);
  }
  (async () => {
    try {
      personas = (await api('personas')).personas || [];
      await sync();
    } catch (e) {
      message('Could not load this workspace. ' + e.message, true);
      render();
    }
  })();
  setInterval(() => {
    if (state && !document.hidden) sync(true);
  }, 5000);
})();
