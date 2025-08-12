const express = require('express');
const http = require('http');
const path = require('path');
const socketio = require('socket.io');
const mailQuizData = require('../client/mailQuizData');

const app = express();
const server = http.createServer(app);
const io = socketio(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3001;

app.use(express.static(path.join(__dirname, '..', 'client')));

app.get('/api/questions', (req, res) => {
  res.json(mailQuizData);
});

// Oyun state değişkenleri
let players = [];       // { id, name, score, answeredCurrent }
let moderator = null;   // { id, name }
let gameStarted = false;
let currentQuestionIndex = -1;

// Lobi verisini döndür
function getLobbyData() {
  return {
    players: players.map(p => ({ id: p.id, name: p.name, score: p.score })),
    moderator: moderator ? { id: moderator.id, name: moderator.name } : null,
    gameStarted,
    totalQuestions: mailQuizData.length
  };
}

// Soru gönderme fonksiyonu
function sendQuestion(index) {
  if (index < 0 || index >= mailQuizData.length) {
    // Oyun bitti
    const results = players
      .slice()
      .sort((a, b) => b.score - a.score)
      .map(p => ({ name: p.name, score: p.score }));

    io.emit('show-results', { results });
    gameStarted = false;
    currentQuestionIndex = -1;
    io.emit('lobby-update', getLobbyData());
    return;
  }

  // Oyuncuların cevap hakkını sıfırla
  players.forEach(p => p.answeredCurrent = false);

  const q = mailQuizData[index];
  console.log(`📨 Soru gönderiliyor: ${index + 1}/${mailQuizData.length} - ${q.question}`);

  io.emit('new-question', {
    index,
    question: q.question,
    options: q.options,
    mailImage: q.mailImage,
    timestamp: Date.now()
  });
}

io.on('connection', socket => {
  console.log(`🔌 Yeni bağlantı: ${socket.id}`);

  // Oyuncu olarak katılma
  socket.on('join-as-player', ({ name }) => {
    if (!name?.trim()) {
      socket.emit('name-error', { message: 'Geçersiz isim.' });
      return;
    }
    name = name.trim();

    if (players.find(p => p.name === name) || (moderator && moderator.name === name)) {
      socket.emit('name-error', { message: 'Bu isim kullanılıyor.' });
      return;
    }

    players.push({ id: socket.id, name, score: 0, answeredCurrent: false });
    socket.role = 'player';
    socket.name = name;

    socket.emit('role-confirmed', { role: 'player' });
    io.emit('lobby-update', getLobbyData());
  });

  // Moderatör olarak katılma
  socket.on('join-as-moderator', ({ name }) => {
    if (!name?.trim()) {
      socket.emit('name-error', { message: 'Geçersiz isim.' });
      return;
    }
    name = name.trim();

    if (moderator) {
      socket.emit('name-error', { message: 'Moderasyon zaten atanmış.' });
      return;
    }
    if (players.find(p => p.name === name)) {
      socket.emit('name-error', { message: 'Bu isim kullanılıyor.' });
      return;
    }

    moderator = { id: socket.id, name };
    socket.role = 'moderator';
    socket.name = name;

    socket.emit('role-confirmed', { role: 'moderator' });
    io.emit('lobby-update', getLobbyData());
  });

  // Oyunu başlat
  socket.on('start-game', () => {
    if (socket.role !== 'moderator') return;
    if (players.length === 0) {
      socket.emit('name-error', { message: 'En az 1 oyuncu gerekli.' });
      return;
    }
    gameStarted = true;
    currentQuestionIndex = 0;
    players.forEach(p => { p.score = 0; p.answeredCurrent = false; });
    io.emit('lobby-update', getLobbyData());
    sendQuestion(currentQuestionIndex);
  });

  // Bir sonraki soruya geç
  socket.on('next-question', () => {
    if (socket.role !== 'moderator') return;
    if (!gameStarted) return;

    currentQuestionIndex++;
    if (currentQuestionIndex >= mailQuizData.length) {
      // Son sorudan sonra sonuç göster
      const results = players
        .slice()
        .sort((a, b) => b.score - a.score)
        .map(p => ({ name: p.name, score: p.score }));

      io.emit('show-results', { results });
      gameStarted = false;
      currentQuestionIndex = -1;
      io.emit('lobby-update', getLobbyData());
      return;
    }

    sendQuestion(currentQuestionIndex);
  });

  // Cevap gönderme
  socket.on('submit-answer', ({ answer, time }) => {
    if (socket.role !== 'player' || !gameStarted) return;
    if (currentQuestionIndex < 0 || currentQuestionIndex >= mailQuizData.length) return;

    const player = players.find(p => p.id === socket.id);
    if (!player || player.answeredCurrent) return;

    player.answeredCurrent = true;

    const currentQ = mailQuizData[currentQuestionIndex];
    const isCorrect = answer === currentQ.correctAnswer;

    const basePoints = 10;
    let scoreChange = 0;
    if (isCorrect) {
      const timeSec = Math.max(0, Math.floor((time || 0) / 1000));
      const timeBonus = Math.max(0, 10 - timeSec);
      scoreChange = basePoints + timeBonus;
    } else {
      scoreChange = -Math.floor(basePoints / 2);
    }

    player.score = Math.max(0, player.score + scoreChange);

    socket.emit('answer-result', { isCorrect, scoreChange, totalScore: player.score });
    io.emit('answer-received', {
      player: { name: player.name },
      answer,
      isCorrect,
      scoreChange,
      totalScore: player.score
    });

    io.emit('lobby-update', getLobbyData());
  });

  // Oyuncu çıkarma
  socket.on('remove-player', ({ playerId }) => {
    if (socket.role !== 'moderator') return;
    players = players.filter(p => p.id !== playerId);
    io.to(playerId).emit('kicked', { reason: 'Moderatör tarafından çıkarıldınız.' });
    io.emit('lobby-update', getLobbyData());
  });

  // Oyunu sıfırla
  socket.on('reset-game', () => {
    if (socket.role !== 'moderator') return;
    players.forEach(p => { p.score = 0; p.answeredCurrent = false; });
    gameStarted = false;
    currentQuestionIndex = -1;
    io.emit('game-reset');
    io.emit('lobby-update', getLobbyData());
  });

  // Bağlantı kopunca
  socket.on('disconnect', () => {
    console.log(`❌ Bağlantı koptu: ${socket.id}`);
    if (moderator && moderator.id === socket.id) {
      moderator = null;
      gameStarted = false;
      currentQuestionIndex = -1;
      players.forEach(p => { p.score = 0; p.answeredCurrent = false; });
      io.emit('game-reset');
      io.emit('lobby-update', getLobbyData());
    } else {
      players = players.filter(p => p.id !== socket.id);
      io.emit('lobby-update', getLobbyData());
    }
  });
});

server.listen(PORT, () => {
  console.log(`🚀 Server çalışıyor: http://localhost:${PORT}`);
});
