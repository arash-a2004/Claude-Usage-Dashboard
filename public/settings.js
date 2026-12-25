import { $, api, empty, escape, notify, stamp, table } from './ui.js';

const dialog = $('dialog');
$('.close').onclick = () => dialog.close();
dialog.onclose = () => $('#modal').replaceChildren();

function showToken({ member, commands, token }) {
  const fields = [['Install token', token], ['macOS / Linux · Terminal', commands.unix], ['Windows · PowerShell', commands.windows]];
  $('#modal').innerHTML = `<h2>Connect ${escape(member.name)}</h2>
    <p>Shown once. Share only the command for this member, privately. It contains the token and may remain in shell history.</p>
    ${fields.map(([label, value], i) => `<div class="line"><b>${label}</b><button data-copy="${i}">Copy</button></div><pre tabindex="0">${escape(value)}</pre>`).join('')}`;
  dialog.showModal();
  for (const button of dialog.querySelectorAll('[data-copy]')) button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(fields[button.dataset.copy][1]);
      button.textContent = 'Copied';
    } catch {
      window.getSelection().selectAllChildren(button.parentNode.nextElementSibling);
      button.textContent = 'Selected · copy manually';
    }
  };
}

const fields = ['input', 'output', 'cacheRead', 'cacheWrite'];
function priceRow(model = {}) {
  return `<tr><td><input required aria-label="Model ID" maxlength="100" placeholder="Model ID" value="${escape(model.model ?? '')}"></td>
    ${fields.map(key => `<td><input required aria-label="${key}" type="number" min="0" max="1000000" step="any" value="${model[key] ?? ''}"></td>`).join('')}
    <td><button type="button" class="remove" aria-label="Remove price">×</button></td></tr>`;
}

function submit(form, action) {
  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try { await action(); } catch (err) { notify(err.message); } finally { button.disabled = false; }
  };
}

export async function settings(content, current) {
  const [people, { monthlyBudgetUsd }, { models }] = await Promise.all([api('members'), api('settings'), api('pricing')]);
  if (!current()) return;
  content.innerHTML = `<section class="panel"><div class="line tools"><h2>Member access</h2>
    <form id="add"><input required name="member" aria-label="Member name" placeholder="Member name" maxlength="80"><button class="primary">Add member</button></form></div>
    <div id="people"></div></section>
    <section class="panel line tools"><div><h2>Monthly budget</h2><p>USD for the whole team. Leave blank to clear the limit.</p></div>
    <form id="budget"><input name="amount" aria-label="Budget in USD" type="number" min="0.01" max="1000000000" step="0.01" placeholder="USD" value="${monthlyBudgetUsd || ''}"><button>Save budget</button></form></section>
    <section class="panel"><form id="prices"><div class="line tools"><h2>Model prices</h2><div class="actions"><button type="button" id="new">Add model</button><button class="primary">Save prices</button></div></div>
    <p>USD per million tokens. Changes apply to all dates. Use the exact model ID and the 5-minute write rate.</p>
    ${table(['Model ID', 'Input', 'Output', 'Cache read', 'Cache write', ''], models.map(priceRow))}</form></section>`;
  const peopleBox = $('#people');
  function refreshMembers(members) {
    peopleBox.innerHTML = members.length ? table(['Member', 'Collector access', 'Last upload', 'Actions'], members.map(m => `<tr data-id="${m.id}">
      <td>${escape(m.name)}</td><td>${m.revokedAt ? 'Revoked' : 'Enabled'}</td><td>${stamp(m.lastSyncAt)}</td>
      <td><button data-action="rename">Rename</button> <button data-action="rotate">Rotate token</button> ${m.revokedAt ? '' : '<button data-action="revoke">Revoke</button>'}</td></tr>`)) : empty('Add a member to create a personal install command.');
  }
  refreshMembers(people.members);
  const add = $('#add');
  submit(add, async () => {
    const result = await api('members', 'POST', { name: add.member.value });
    showToken(result);
    add.reset();
    refreshMembers((await api('members')).members);
  });
  peopleBox.onclick = async event => {
    const action = event.target.dataset.action;
    if (!action) return;
    const row = event.target.closest('tr');
    const member = row.cells[0].textContent;
    const path = 'members/' + row.dataset.id;
    try {
      if (action === 'rename') {
        const name = prompt('Member name', member);
        if (!name || name === member) return;
        await api(path, 'PATCH', { name });
      } else {
        if (!confirm(`${action === 'rotate' ? 'Rotate' : 'Revoke'} the token for ${member}? The old token stops working immediately. Usage history is kept.`)) return;
        const result = await api(path + '/' + action, 'POST');
        if (result.token) showToken(result);
      }
      refreshMembers((await api('members')).members);
    } catch (err) { notify(err.message); }
  };
  const budget = $('#budget');
  submit(budget, async () => {
    await api('settings', 'PUT', { monthlyBudgetUsd: budget.amount.value ? budget.amount.valueAsNumber : null });
    notify('Budget saved.');
  });
  const prices = $('#prices');
  const body = $('tbody', prices);
  $('#new').onclick = () => {
    body.insertAdjacentHTML('afterbegin', priceRow());
    $('input', body).focus();
  };
  body.onclick = e => { if (e.target.matches('.remove')) e.target.closest('tr').remove(); };
  submit(prices, async () => {
    const models = Array.from(body.rows, row => {
      const [id, ...rates] = row.querySelectorAll('input');
      return { model: id.value.trim(), ...Object.fromEntries(fields.map((key, i) => [key, rates[i].valueAsNumber])) };
    });
    if (!models.length || new Set(models.map(m => m.model)).size !== models.length) throw new Error('Enter at least one model and use unique IDs.');
    await api('pricing', 'PUT', { models });
    notify('Model prices saved.');
  });
}
