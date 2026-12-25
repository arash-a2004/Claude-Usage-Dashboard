export const $ = (selector, root = document) => root.querySelector(selector);
export const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const number = n => n.toLocaleString('en-US');
export const compact = n => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
export const money = n => n == null ? 'Unpriced' : n > 0 && n < 0.01 ? '<$0.01' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const cost = row => money(row.costUsd) + (row.costUsd != null && row.unpricedRequests ? '*' : '');
export const date = (time, options = {}) => new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...options });
export const stamp = time => time ? date(time, { hour: 'numeric', minute: '2-digit' }) : 'Never';
export const colors = ['#d47854', '#487f74', '#9d9acc', '#dfb25e', '#6a92bc', '#b36a87'];
export const empty = text => `<div class="empty">${text}</div>`;
export const table = (headers, rows) => `<div class="scroll"><table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  members: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M17 14a5 5 0 0 1 5 5v2',
  models: 'M12 2 2 7l10 5 10-5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  settings: 'M3 6h4m4 0h10M3 18h10m4 0h4M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  refresh: 'M21 4v6h-6M3 20v-6h6M20 9a8.5 8.5 0 0 0-16-1M4 15a8.5 8.5 0 0 0 16 1',
  cost: 'M12 2v20m5-15c-2-3-10-3-10 1 0 5 10 3 10 8 0 4-8 4-11 1',
  requests: 'M2 12h5l3-9 4 18 3-9h5',
  calendar: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4',
};
export const icon = name => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;

export async function api(path, method = 'GET', data) {
  const res = await fetch('/api/' + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (res.status === 401 && path !== 'login') location.reload();
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

let timeout;
export function notify(message) {
  const notice = $('#notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(timeout);
  timeout = setTimeout(() => notice.hidden = true, 5000);
}
