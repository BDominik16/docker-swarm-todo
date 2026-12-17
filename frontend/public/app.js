// Hajszálpontos – fodrász-időpontfoglaló, kliensoldali logika
const $ = (id) => document.getElementById(id);
const seenReplicas = new Set();
let selectedTime = null;

// Közös API-hívó: JSON-t küld és fogad, és kijelzi, melyik replika válaszolt
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (data.servedBy) {
    $('served-by').textContent = data.servedBy;
    seenReplicas.add(data.servedBy);
    $('replicas').textContent = seenReplicas.size;
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showMsg(text, type = '') {
  const el = $('msg');
  el.textContent = text || '';
  el.className = 'msg ' + type;
}

const pad = (n) => String(n).padStart(2, '0');
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// "2027-01-15 10:30" -> { day: "jan. 15., P", time: "10:30" }
function formatSlot(slot) {
  const [date, time] = slot.split(' ');
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString('hu-HU', {
    month: 'short', day: 'numeric', weekday: 'short',
  });
  return { day, time };
}

// Szolgáltatások betöltése a legördülő listába
async function loadServices() {
  const data = await api('/api/services');
  const select = $('service');
  select.innerHTML = '';
  for (const s of data.services) {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    select.appendChild(opt);
  }
}

// A kiválasztott nap szabad időpontjai gombokként
async function loadSlots() {
  const box = $('slots');
  selectedTime = null;
  $('submit').disabled = true;
  box.innerHTML = '';
  const date = $('date').value;
  if (!date) return;

  try {
    const data = await api(`/api/slots?date=${encodeURIComponent(date)}`);
    if (data.closed) {
      box.innerHTML = '<span class="info">Ezen a napon zárva vagyunk.</span>';
      return;
    }
    if (data.slots.length === 0) {
      box.innerHTML = '<span class="info">Erre a napra már nincs szabad időpont.</span>';
      return;
    }
    for (const t of data.slots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot';
      btn.textContent = t;
      btn.addEventListener('click', () => {
        document.querySelectorAll('.slot').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedTime = t;
        $('submit').disabled = false;
      });
      box.appendChild(btn);
    }
  } catch (err) {
    box.innerHTML = '';
    showMsg('Nem sikerült betölteni az időpontokat: ' + err.message, 'err');
  }
}

// Közelgő foglalások listája (textContent: a beírt név nem futhat le kódként)
async function loadBookings() {
  const list = $('bookings');
  try {
    const data = await api('/api/bookings');
    list.innerHTML = '';
    if (data.bookings.length === 0) {
      const li = document.createElement('li');
      li.innerHTML = '<span class="info">Még nincs foglalás.</span>';
      list.appendChild(li);
      return;
    }
    for (const b of data.bookings) {
      const { day, time } = formatSlot(b.slot);
      const li = document.createElement('li');

      const when = document.createElement('div');
      when.className = 'when';
      const tEl = document.createElement('b');
      tEl.textContent = time;
      const dEl = document.createElement('span');
      dEl.textContent = day;
      when.append(tEl, dEl);

      const who = document.createElement('div');
      who.className = 'who';
      const nEl = document.createElement('b');
      nEl.textContent = b.customer_name;
      const sEl = document.createElement('span');
      sEl.textContent = b.service;
      who.append(nEl, sEl);

      const cancel = document.createElement('button');
      cancel.className = 'cancel';
      cancel.type = 'button';
      cancel.textContent = 'Lemondás';
      cancel.addEventListener('click', () => cancelBooking(b.id));

      li.append(when, who, cancel);
      list.appendChild(li);
    }
  } catch (err) {
    showMsg('Nem sikerült betölteni a foglalásokat: ' + err.message, 'err');
  }
}

async function cancelBooking(id) {
  if (!confirm('Biztosan lemondod ezt a foglalást?')) return;
  try {
    await api(`/api/bookings/${id}`, { method: 'DELETE' });
    showMsg('A foglalást lemondtuk.', 'ok');
    await Promise.all([loadBookings(), loadSlots()]);
  } catch (err) { showMsg(err.message, 'err'); }
}

// Foglalás elküldése
$('booking-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selectedTime) return;
  const body = {
    name: $('name').value.trim(),
    service: $('service').value,
    date: $('date').value,
    time: selectedTime,
  };
  try {
    const data = await api('/api/bookings', { method: 'POST', body: JSON.stringify(body) });
    const { day, time } = formatSlot(data.booking.slot);
    showMsg(`Sikeres foglalás: ${day} ${time} – ${data.booking.service}`, 'ok');
    $('name').value = '';
  } catch (err) {
    showMsg(err.message, 'err'); // pl. 409: "Ez az időpont már foglalt."
  }
  await Promise.all([loadBookings(), loadSlots()]);
});

$('date').addEventListener('change', () => { showMsg(''); loadSlots(); });
$('refresh').addEventListener('click', () => { loadBookings(); loadSlots(); });

// Indulás: a mai nap az alapértelmezett, korábbi napot nem lehet választani
$('date').min = todayStr();
$('date').value = todayStr();
loadServices().catch((err) => showMsg(err.message, 'err'));
loadSlots();
loadBookings();