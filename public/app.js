import { $, api, colors, compact, cost, date, empty, escape, icon, money, notify, number, stamp, table } from './ui.js';
import { settings } from './settings.js';

const pages = { overview: 'Overview', members: 'Members', models: 'Models', settings: 'Settings' };
const series = [ ['inputTokens', 'Input'], ['outputTokens', 'Output'], ['cacheReadTokens', 'Cache read'], ['cacheWriteTokens', 'Cache write'] ];
const content = $('#content');
const custom = $('#custom');
const day = 86400000;
const localDay = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const startDay = value => new Date(value + 'T00:00:00');
let period = '7';
let chart;
let revision = 0;

function range() {
  const now = new Date();
  const last = period === 'custom' ? startDay(custom.end.value) : startDay(localDay(now));
  const from = period === 'custom' ? startDay(custom.start.value) : new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1 - Number(period));
  const to = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  const hourly = localDay(from) === localDay(last);
  const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), tz: -now.getTimezoneOffset(), bucket: hourly ? 'hour' : 'day' });
  const label = (hourly ? '' : date(from, from.getFullYear() === last.getFullYear() ? {} : {year: 'numeric'}) + ' – ') + date(last, { year: 'numeric' });
  return { query, label, from, to, hourly };
}

function statsCards(totals, members, personal = false) {
  const { totalTokens, requests, sessions, unpricedRequests, activeMembers } = totals;
  const cards = [
    ['models', 'Total tokens', compact(totalTokens), `${number(totalTokens)} tokens across all models`],
    ['cost', 'Estimated cost', cost(totals), unpricedRequests ? `${number(unpricedRequests)} unpriced ${unpricedRequests === 1 ? 'request' : 'requests'}` : 'At API list prices'],
    ['requests', 'Requests', number(requests), `${number(sessions)} ${sessions === 1 ? 'session' : 'sessions'}`],
    personal ? ['members', 'Last seen', stamp(totals.lastSeenAt), 'Within selected dates'] : ['members', 'Active members', number(activeMembers), `Out of ${members.length} team ${members.length === 1 ? 'member' : 'members'}`],
  ];
  return `<div class="metrics">${cards.map(([type, title, value, hint], i) => `<section class="panel metric" style="--accent:${colors[i]}">
    <div class="line">${title}<span class="tile">${icon(type)}</span></div><strong>${value}</strong><small>${hint}</small></section>`).join('')}</div>`;
}

function usageChart(points, { from, to, hourly }) {
  const buckets = new Map(points.map(p => [p.bucket, p]));
  const keys = [];
  if (hourly) {
    for (let h = 0; h < 24; h++) keys.push(`${localDay(from)}T${String(h).padStart(2, '0')}:00`);
  } else {
    for (const d = new Date(from); d < to; d.setDate(d.getDate() + 1)) keys.push(localDay(d));
  }
  const chartPanel = $('#usage');
  chartPanel.innerHTML = `<div class="line"><h2>Token usage</h2><small>${hourly ? 'Hourly' : 'Daily'}</small></div>
    <div class="legend">${series.map(([, name], i) => `<span><i style="background:${colors[i]}"></i>${name}</span>`).join('')}</div>
    <div class="plot"><canvas aria-label="Tokens by type and time" role="img"></canvas></div>`;
  chart = new Chart($('canvas', chartPanel), {
    type: 'bar',
    data: {
      labels: keys.map(k => hourly ? k.slice(11) : date(startDay(k))),
      datasets: series.map(([key, label], i) => ({
        label, data: keys.map(k => buckets.get(k)?.[key] ?? 0), backgroundColor: colors[i],
        maxBarThickness: 52, borderRadius: 4, borderSkipped: 'middle', categoryPercentage: 0.76,
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { footer: items => `Total: ${number(items.reduce((sum, item) => sum + item.raw, 0))}` } } },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { maxRotation: 0, maxTicksLimit: 10, color: '#75736d' } },
        y: { stacked: true, beginAtZero: true, border: { display: false }, grid: { color: '#eeeae4' }, ticks: { callback: compact, maxTicksLimit: 6, precision: 0, color: '#75736d' } },
      },
    },
  });
}

function budgetPanel(limit, month) {
  const spent = month.costUsd ?? 0;
  const percent = limit && month.costUsd !== null ? spent / limit * 100 : null;
  const progress = Math.min(100, percent ?? 0);
  return `<section class="panel budget"><div class="line"><h2>Monthly budget</h2><a href="#settings" aria-label="Edit budget">${icon('settings')}</a></div>
    <div class="gauge"><svg viewBox="0 0 220 122" aria-hidden="true">
      <path d="M14 110a96 96 0 0 1 192 0" stroke="#edeae4"/>
      <path d="M14 110a96 96 0 0 1 192 0" pathLength="100" stroke="${percent > 100 ? '#c44935' : '#487f74'}" stroke-dasharray="${progress} 100"/>
    </svg><div><strong>${percent == null ? money(month.costUsd) : Math.round(percent) + '%'}</strong><small>${percent == null ? 'This month' : 'Budget used'}</small></div></div>
    ${limit ? `<div class="line"><span>${cost(month)} spent</span><span>${money(limit)} limit</span></div>` : '<a class="button" href="#settings">Set monthly budget</a>'}
    <small>${month.unpricedRequests ? '* Excludes unpriced requests' : limit ? `${money(Math.abs(limit - spent))} ${spent > limit ? 'over budget' : 'remaining'}` : 'No monthly limit set'}</small></section>`;
}

function rankings(rows, key, title, page) {
  const total = rows.reduce((sum, row) => sum + row.totalTokens, 0);
  return `<section class="panel"><div class="line"><h2>${title}</h2><a class="link" href="#${page}">View all →</a></div>
    ${rows.length ? rows.slice(0, 5).map((row, i) => `<a class="rank" href="#${page}${row.id ? '/' + row.id : ''}">
    <div class="line"><span>${escape(row[key])}</span><b>${compact(row.totalTokens)}</b></div>
    <div class="track"><div style="width:${total ? row.totalTokens / total * 100 : 0}%;background:${colors[i]}"></div></div></a>`).join('') : empty('No activity in this period.')}</section>`;
}

function modelTable(rows) {
  const total = rows.reduce((sum, row) => sum + row.totalTokens, 0);
  return `<section class="panel"><h2>Usage by model</h2>${rows.length ? table(['Model', 'Requests', 'Input', 'Output', 'Cache read', 'Cache write', 'Tokens', 'Cost', 'Token share'], rows.map((row, i) => {
    const pct = total ? row.totalTokens / total * 100 : 0;
    return `<tr><td><i style="background:${colors[i % colors.length]}"></i>${escape(row.model)}</td>${values(row)}<td>${pct.toFixed(1)}%<div class="track"><div style="width:${pct}%;background:${colors[i % colors.length]}"></div></div></td></tr>`;
  })) : empty('No model usage in this period.')}</section>`;
}

function values(row) {
  return [row.requests, ...series.map(([key]) => row[key]), row.totalTokens].map(n => `<td>${number(n)}</td>`).join('') + `<td>${cost(row)}</td>`;
}

function memberTable(rows) {
  if (!rows.length) return '<section class="panel empty">No members yet. <a class="link" href="#settings">Add a member →</a></section>';
  return `<section class="panel"><div class="line"><h2>Team usage</h2><a class="link" href="#settings">Manage members →</a></div>
    ${table(['Member', 'Requests', 'Input', 'Output', 'Cache read', 'Cache write', 'Tokens', 'Cost', 'Sessions', 'Last seen'], rows.map(row =>
      `<tr data-member="${row.id}"><td><a class="link" href="#members/${row.id}">${escape(row.name)}</a>${row.revokedAt ? ' · Revoked' : ''}</td>${values(row)}<td>${number(row.sessions)}</td><td>${stamp(row.lastSeenAt)}</td></tr>`))}</section>`;
}

function heatmap(cells) {
  const counts = new Map(cells.map(c => [c.weekday * 24 + c.hour, c.requests]));
  const max = Math.max(1, ...counts.values());
  const grid = ['<span></span>', ...Array.from({length: 24}, (_, i) => `<span>${i % 3 ? '' : i + 'h'}</span>`)];
  for (const [dayIndex, label] of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].entries()) {
    grid.push(`<span>${label}</span>`);
    for (let h = 0; h < 24; h++) {
      const count = counts.get(dayIndex * 24 + h) || 0;
      grid.push(`<div title="${label} ${h}:00 · ${count} requests" style="background:${count ? `rgba(72,127,116,${0.18 + 0.82 * count / max})` : '#efede7'}"></div>`);
    }
  }
  return `<section class="panel"><h2>Request activity</h2><div class="scroll"><div class="heat">${grid.join('')}</div></div></section>`;
}

async function render() {
  const current = ++revision;
  const [route, id] = location.hash.slice(1).split('/');
  const page = Object.hasOwn(pages, route) ? route : 'overview';
  const personal = page === 'members' && id;
  const { query, label, ...dates } = range();
  $('#title').textContent = pages[page];
  $('#subtitle').innerHTML = page === 'settings' ? 'Manage collector access, budget and model prices.' : `${icon('calendar')} ${label}`;
  $('#period').hidden = page === 'settings';
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.hash === '#' + page);
  for (const b of document.querySelectorAll('[data-days]')) b.setAttribute('aria-pressed', b.dataset.days === period);
  chart?.destroy();
  content.innerHTML = '<p>Loading…</p>';
  try {
    if (page === 'settings') return await settings(content, () => current === revision);
    if (personal) query.set('memberId', id);
    const now = new Date();
    const month = new URLSearchParams({ from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), to: now.toISOString() });
    const overview = page === 'overview';
    const [membersData, modelsData, usage, summary, budget, monthStats, activity] = await Promise.all([
      page !== 'models' && api('stats/members?' + query),
      (overview || personal || page === 'models') && api('stats/models?' + query),
      (overview || personal) && api('stats/series?' + query),
      overview && api('stats/summary?' + query), overview && api('settings'), overview && api('stats/summary?' + month),
      personal && api('stats/activity?' + query),
    ]);
    if (current !== revision) return;
    const members = membersData.members?.sort((a, b) => b.totalTokens - a.totalTokens);
    const models = modelsData.models;
    if (overview) {
      const intro = !members.length ? '<div class="intro"><span><b>Connect your first collector</b> · Add a member to get a personal install command.</span><a href="#settings" class="button primary">Add member</a></div>' : '';
      content.innerHTML = intro + statsCards(summary, members) + `<div class="split"><section id="usage" class="panel"></section>${budgetPanel(budget.monthlyBudgetUsd, monthStats)}</div>
        <div class="pair">${rankings(members.filter(m => m.requests), 'name', 'Top members', 'members')}${rankings(models, 'model', 'Model usage', 'models')}</div>`;
      usageChart(usage.points, dates);
    } else if (personal) {
      const member = members.find(m => m.id === Number(id));
      if (!member) throw new Error('Member not found.');
      $('#title').innerHTML = `<a href="#members" aria-label="Back to members">←</a> ${escape(member.name)}`;
      content.innerHTML = statsCards(member, members, true) + '<section id="usage" class="panel"></section>' + modelTable(models) + heatmap(activity.cells);
      usageChart(usage.points, dates);
    } else content.innerHTML = page === 'members' ? memberTable(members) : modelTable(models);
    if ((models ?? members).some(row => row.unpricedRequests)) content.insertAdjacentHTML('beforeend', '<small>* Estimates exclude unpriced requests. Add missing rates in <a class="link" href="#settings">Settings</a>.</small>');
  } catch (err) {
    if (current === revision) content.innerHTML = `<p role="alert">${escape(err.message)}</p>`;
  }
}

$('nav').innerHTML = Object.entries(pages).map(([key, label]) => `<a href="#${key}">${icon(key)}${label}</a>`).join('');
$('#refresh').innerHTML = icon('refresh');
$('#refresh').onclick = render;
$('#logout').onclick = async () => {
  try { await api('logout', 'POST'); location.reload(); } catch (err) { notify(err.message); }
};
content.addEventListener('click', e => {
  const row = e.target.closest('[data-member]');
  if (row) location.hash = `members/${row.dataset.member}`;
});
$('.segmented').onclick = event => {
  const days = event.target.dataset.days;
  if (!days) return;
  if (days === 'custom') {
    const { from, to } = range();
    custom.start.value = localDay(from);
    custom.end.value = localDay(new Date(to - 1));
    custom.hidden = false;
  } else {
    custom.hidden = true;
    period = days;
    render();
  }
};
custom.onsubmit = event => {
  event.preventDefault();
  const span = (custom.end.valueAsNumber - custom.start.valueAsNumber) / day;
  if (span < 0 || span > 365) return notify('Select a range from 1 to 366 days.');
  period = 'custom';
  render();
};
$('#login').onsubmit = async event => {
  event.preventDefault();
  try {
    await api('login', 'POST', { password: event.target.password.value });
    location.reload();
  } catch (err) { $('#login [role=alert]').textContent = err.message; }
};
try {
  const session = await api('auth');
  $('#login').hidden = session.loggedIn;
  if (session.loggedIn) {
    $('#dashboard').hidden = false;
    $('#logout').hidden = !session.passwordProtected;
    window.addEventListener('hashchange', render);
    render();
  } else $('#login input').focus();
} catch (err) { notify(err.message); }
