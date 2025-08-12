import mailQuizData from './client/mailQuizData.js';

const socket = io();

const ekranGiris = document.getElementById('giris-ekrani');
const ekranLobby = document.getElementById('lobby-ekrani');
const ekranQuiz = document.getElementById('quiz-ekrani');
const ekranSonuc = document.getElementById('sonuc-ekrani');

const inputIsim = document.getElementById('input-isim');
const btnOyuncu = document.getElementById('btn-oyuncu');
const btnModerator = document.getElementById('btn-moderator');
const girisHata = document.getElementById('giris-hata');

const oyuncuListesi = document.getElementById('oyuncu-listesi');
const puanTablosu = document.getElementById('puan-tablosu');

const btnStartGame = document.getElementById('btn-start-game');
const btnNextQuestion = document.getElementById('btn-next-question');
const btnResetGame = document.getElementById('btn-reset-game');

const mailImg = document.getElementById('mail-img');
const soruMetni = document.getElementById('soru-metni');
const seceneklerDiv = document.getElementById('secenekler');
const soruIndexSpan = document.getElementById('soru-index');
const canliPuanlar = document.getElementById('canli-puanlar');
const cevapHaber = document.getElementById('cevap-haber');

const sonucListesi = document.getElementById('sonuc-listesi');
const btnGeriLobby = document.getElementById('btn-geri-lobby');

let benimRole = null;
let benimIsim = '';
let suankiSoruIndex = -1;
let totalQuestions = mailQuizData.length;
let cevapBaslangic = null;

const cevapGecmisi = {};

// Görünür ekranı değiştir
function ekranGoster(hedef) {
  [ekranGiris, ekranLobby, ekranQuiz, ekranSonuc].forEach(el => el.classList.remove('aktif'));
  [ekranGiris, ekranLobby, ekranQuiz, ekranSonuc].forEach(el => el.classList.add('pasif'));
  hedef.classList.remove('pasif');
  hedef.classList.add('aktif');
}

// Giriş işlemleri
btnOyuncu.addEventListener('click', () => {
  const isim = inputIsim.value.trim();
  if (!isim) { girisHata.textContent = 'Lütfen isim girin.'; return; }
  benimIsim = isim;
  socket.emit('join-as-player', { name: isim });
});

btnModerator.addEventListener('click', () => {
  const isim = inputIsim.value.trim();
  if (!isim) { girisHata.textContent = 'Lütfen isim girin.'; return; }
  benimIsim = isim;
  socket.emit('join-as-moderator', { name: isim });
});

// Moderatör kontrolleri
btnStartGame.addEventListener('click', () => {
  socket.emit('start-game');
  btnStartGame.classList.add('gizle');
  btnNextQuestion.classList.remove('gizle');
});

btnNextQuestion.addEventListener('click', () => {
  socket.emit('next-question');
});

btnResetGame.addEventListener('click', () => {
  if (!confirm('Oyunu sıfırlamak istediğine emin misin?')) return;
  socket.emit('reset-game');
});

btnGeriLobby.addEventListener('click', () => {
  ekranGoster(ekranLobby);
});

// Role göre ekran ve buton kontrolü
socket.on('role-confirmed', data => {
  benimRole = data.role;

  // Giriş ekranını gizle, lobi ekranını göster
  ekranGoster(ekranLobby);
  girisHata.textContent = '';

  if (benimRole === 'moderator') {
    // Moderatör butonları görünür
    btnStartGame.classList.remove('gizle');
    btnNextQuestion.classList.add('gizle'); // Başlangıçta sadece start görünür
    btnResetGame.classList.remove('gizle');
    // Quiz ekranı moderatör için gizli
    ekranQuiz.classList.add('pasif');
  } else if (benimRole === 'player') {
    // Oyuncu butonları gizli
    btnStartGame.classList.add('gizle');
    btnNextQuestion.classList.add('gizle');
    btnResetGame.classList.add('gizle');
  }
});

// Lobby güncelle
socket.on('lobby-update', data => {
  oyuncuListesi.innerHTML = '';
  (data.players || []).forEach(p => {
    const li = document.createElement('li');
    li.textContent = `${p.name} (${p.score || 0})`;

    if (benimRole === 'moderator') {
      const btnCikar = document.createElement('button');
      btnCikar.textContent = 'Çıkar';
      btnCikar.addEventListener('click', () => socket.emit('remove-player', { playerId: p.id }));
      li.appendChild(btnCikar);
    }

    oyuncuListesi.appendChild(li);
  });

  puanTablosu.innerHTML = '';
  (data.players || []).slice().sort((a,b) => b.score - a.score).forEach(p => {
    const li = document.createElement('li');
    li.textContent = p.name;
    const span = document.createElement('span');
    span.textContent = p.score || 0;
    li.appendChild(span);
    puanTablosu.appendChild(li);
  });

  if (typeof data.totalQuestions === 'number') {
    totalQuestions = data.totalQuestions;
  }
});

// Yeni soru geldiğinde — sadece oyuncular görür ve cevaplar
socket.on('new-question', data => {
  if (benimRole !== 'player') return;

  ekranGoster(ekranQuiz);

  suankiSoruIndex = data.index;
  soruIndexSpan.textContent = `${suankiSoruIndex + 1} / ${totalQuestions}`;

  mailImg.onerror = () => { mailImg.src = '/img/placeholder.png'; };
  mailImg.src = data.mailImage || '/img/placeholder.png';

  soruMetni.textContent = data.question || '';
  seceneklerDiv.innerHTML = '';
  cevapHaber.textContent = '';
  cevapBaslangic = Date.now();

  (data.options || []).forEach(opt => {
    const btn = document.createElement('button');
    btn.textContent = opt;
    btn.disabled = false;
    btn.addEventListener('click', () => {
      Array.from(seceneklerDiv.children).forEach(b => b.disabled = true);
      btn.style.opacity = '0.9';
      const gecikme = Date.now() - cevapBaslangic;
      socket.emit('submit-answer', { answer: opt, time: gecikme });
    });
    seceneklerDiv.appendChild(btn);
  });
});

// Cevap sonucu (kendine)
socket.on('answer-result', d => {
  if (!d) return;
  cevapHaber.style.color = d.isCorrect ? '#9ef01a' : '#ff9b9b';
  cevapHaber.textContent = d.isCorrect
    ? `Doğru! Puan değişimi: ${d.scoreChange} — Toplam: ${d.totalScore}`
    : `Yanlış. Puan değişimi: ${d.scoreChange} — Toplam: ${d.totalScore}`;

  if (!cevapGecmisi[benimIsim]) cevapGecmisi[benimIsim] = [];
  cevapGecmisi[benimIsim].push({
    question: soruMetni.textContent,
    correct: d.isCorrect,
    selectedAnswer: d.isCorrect ? null : 'Yanlış cevap',
    scoreChange: d.scoreChange,
    totalScore: d.totalScore
  });
});

// Canlı puan güncellemesi
socket.on('answer-received', d => {
  let mevcut = Array.from(canliPuanlar.children).find(li => li.dataset.name === d.player.name);
  if (mevcut) {
    mevcut.querySelector('.skor').textContent = d.totalScore;
  } else {
    const li = document.createElement('li');
    li.dataset.name = d.player.name;
    li.innerHTML = `${d.player.name} <span class="skor">${d.totalScore}</span>`;
    canliPuanlar.appendChild(li);
  }
});

// Sonuçları gösterirken cevap geçmişi de göster
socket.on('show-results', data => {
  ekranGoster(ekranSonuc);
  sonucListesi.innerHTML = '';

  (data.results || []).forEach(r => {
    const cevapler = cevapGecmisi[r.name] || [];
    let detaylar = '';
    cevapler.forEach((c,i) => {
      detaylar += `${i+1}. ${c.question} - ${c.correct ? '✔️ Doğru' : '❌ Yanlış'} (Puan: ${c.totalScore})\n`;
    });

    const li = document.createElement('li');
    li.textContent = `${r.name} — ${r.score}\n${detaylar}`;
    sonucListesi.appendChild(li);
  });
});

// Oyun sıfırlandığında
socket.on('game-reset', () => {
  ekranGoster(ekranLobby);
  canliPuanlar.innerHTML = '';
  puanTablosu.innerHTML = '';
  oyuncuListesi.innerHTML = '';
  cevapHaber.textContent = '';
  suankiSoruIndex = -1;
  for (const key in cevapGecmisi) delete cevapGecmisi[key];
});

// Kick yeme durumu
socket.on('kicked', data => {
  alert('Sistemden çıkarıldınız: ' + (data.reason || 'Sebep yok'));
  ekranGoster(ekranGiris);
});

// Başlangıçta giriş ekranı göster
ekranGoster(ekranGiris);
