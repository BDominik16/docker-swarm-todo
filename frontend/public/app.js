// Feladatkezelő – kliensoldali logika
const list = document.getElementById('tasks');
const form = document.getElementById('new-task');
const input = document.getElementById('title');
const errorBox = document.getElementById('error');
const servedBy = document.getElementById('served-by');
const replicasBox = document.getElementById('replicas');
const seenReplicas = new Set();

// Közös API-hívó: JSON-t küld és fogad, és kijelzi, melyik replika válaszolt
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (data.servedBy) {
    servedBy.textContent = data.servedBy;
    seenReplicas.add(data.servedBy);
    replicasBox.textContent = seenReplicas.size;
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showError(msg) {
  errorBox.textContent = msg || '';
}

// A lista kirajzolása (textContent-tel, így a beírt szöveg nem futhat le kódként)
function render(tasks) {
  list.innerHTML = '';
  if (tasks.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Még nincs feladat. Adj hozzá egyet!';
    list.appendChild(li);
    return;
  }
  for (const t of tasks) {
    const li = document.createElement('li');
    if (t.done) li.classList.add('done');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = t.done;
    cb.addEventListener('change', () => toggle(t.id, cb.checked));

    const span = document.createElement('span');
    span.textContent = t.title;

    const del = document.createElement('button');
    del.className = 'ghost';
    del.type = 'button';
    del.title = 'Törlés';
    del.textContent = '✕';
    del.addEventListener('click', () => remove(t.id));

    li.append(cb, span, del);
    list.appendChild(li);
  }
}

async function load() {
  try {
    const data = await api('/api/tasks');
    render(data.tasks);
    showError('');
  } catch (err) {
    showError('Nem sikerült betölteni a feladatokat: ' + err.message);
  }
}

async function toggle(id, done) {
  try {
    await api(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ done }) });
    await load();
  } catch (err) { showError(err.message); }
}

async function remove(id) {
  try {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    await load();
  } catch (err) { showError(err.message); }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = input.value.trim();
  if (!title) return;
  try {
    await api('/api/tasks', { method: 'POST', body: JSON.stringify({ title }) });
    input.value = '';
    await load();
  } catch (err) { showError(err.message); }
});

document.getElementById('refresh').addEventListener('click', load);
load();