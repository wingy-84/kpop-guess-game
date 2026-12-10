const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'script.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', '..', 'style.css'), 'utf8');
const plan = fs.readFileSync(path.join(__dirname, '..', '..', 'knowledge', 'plan.md'), 'utf8');
const feedbackForm = fs.readFileSync(path.join(__dirname, '..', 'ISSUE_TEMPLATE', 'feedback.yml'), 'utf8');

function createGame({ random = Math.random } = {}) {
  let document;
  const stored = new Map();
  const bestLabels = ['emoji', 'dance', 'mv'].map(mode => ({ dataset: { bestScore: mode }, textContent: '' }));
  const ids = [
    'game-modal', 'question-clue', 'feedback', 'round-status', 'question-difficulty',
    'game-title', 'modal-kicker', 'artist-hint', 'answer-input', 'answer-form',
    'next-btn', 'hint-btn', 'answer-btn', 'close-modal', 'emoji-preview'
  ];
  const elements = Object.fromEntries(ids.map(id => [id, {
    id,
    textContent: '',
    value: '',
    disabled: false,
    hidden: id === 'game-modal' || id === 'next-btn',
    className: '',
    listeners: {},
    addEventListener(type, listener) {
      (this.listeners[type] ||= []).push(listener);
    },
    click() {
      for (const listener of this.listeners.click || []) listener({ target: this, preventDefault() {} });
    },
    focus() {
      document.activeElement = this;
    },
    closest(selector) {
      return selector === '[hidden]' && this.id === 'answer-input' && elements['answer-form'].hidden
        ? elements['answer-form']
        : null;
    },
    classList: { toggle() {}, remove() {} }
  }]));
  elements['game-modal'].querySelectorAll = () =>
    ['close-modal', 'answer-input', 'hint-btn', 'answer-btn', 'next-btn']
      .map(id => elements[id])
      .filter(element => !element.hidden && !element.disabled && !element.closest('[hidden]'));

  const cards = ['emoji', 'dance', 'mv'].map(mode => ({
    dataset: { mode },
    addEventListener(type, listener) {
      if (type === 'click') this.onClick = listener;
    },
    focus() {
      document.activeElement = this;
    }
  }));
  const nativeMath = Object.create(Math);
  nativeMath.random = random;
  document = {
    body: { style: {} },
    activeElement: cards[0],
    listeners: {},
    querySelector(selector) {
      return elements[selector.slice(1)];
    },
    querySelectorAll(selector) {
      if (selector === '[data-best-score]') return bestLabels;
      return cards;
    },
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    }
  };
  const localStorage = {
    getItem(key) { return stored.has(key) ? stored.get(key) : null; },
    setItem(key, value) { stored.set(key, String(value)); }
  };
  const sandbox = { document, Math: nativeMath, console, localStorage };
  vm.runInNewContext(`${source}\nglobalThis.inspectGame = () => ({ questions, currentQuestion, score, questionIndex, roundComplete, roundQuestions, currentMode });`, sandbox);
  return { cards, document, elements, bestLabels, stored, inspect: () => sandbox.inspectGame() };
}

function submit(game, answer) {
  game.elements['answer-input'].value = answer;
  game.elements['answer-form'].listeners.submit[0]({ preventDefault() {} });
}

test('all modes score correct answers, keep reveals unscored, complete and replay rounds', () => {
  const game = createGame();
  for (const mode of ['emoji', 'dance', 'mv']) {
    game.cards.find(card => card.dataset.mode === mode).onClick();
    const total = game.inspect().questions[mode].length;
    assert.match(game.elements['round-status'].textContent, new RegExp(`/ ${total} 題`));

    game.elements['answer-btn'].click();
    game.elements['next-btn'].click();
    assert.equal(game.inspect().score, 0);

    while (!game.inspect().roundComplete) {
      const before = game.inspect();
      submit(game, before.currentQuestion.answers[0]);
      assert.equal(game.inspect().score, before.score + 1);
      game.elements['next-btn'].click();
    }
    assert.equal(game.elements['question-clue'].textContent, `你答對 ${total - 1} / ${total} 題`);
    game.elements['next-btn'].click();
    assert.equal(game.inspect().questionIndex, 0);
    assert.equal(game.inspect().roundComplete, false);
  }
});

test('personal best is saved separately for each mode and does not decrease', () => {
  const game = createGame({ random: () => 0 });
  game.cards.find(card => card.dataset.mode === 'emoji').onClick();
  const total = game.inspect().questions.emoji.length;
  while (!game.inspect().roundComplete) {
    submit(game, game.inspect().currentQuestion.answers[0]);
    game.elements['next-btn'].click();
  }
  assert.match(game.bestLabels[0].textContent, new RegExp(`個人最佳 ${total} / ${total} 題`));
  game.elements['next-btn'].click();
  while (!game.inspect().roundComplete) {
    game.elements['answer-btn'].click();
    game.elements['next-btn'].click();
  }
  assert.match(game.elements.feedback.textContent, new RegExp(`個人最佳 ${total} 題`));
  assert.match(game.bestLabels[0].textContent, new RegExp(`個人最佳 ${total} / ${total} 題`));
  assert.equal(game.bestLabels[1].textContent, '');
});

test('home page links to a structured GitHub feedback form', () => {
  assert.match(html, /issues\/new\?template=feedback\.yml/);
  assert.match(html, /提供遊戲回饋/);
  assert.match(feedbackForm, /id: feedback_type/);
  assert.match(feedbackForm, /id: details/);
});

test('answer matching accepts normalized full aliases and rejects partial matches', () => {
  const game = createGame({ random: () => 0 });
  game.cards.find(card => card.dataset.mode === 'emoji').onClick();
  const alias = game.inspect().currentQuestion.answers[0];
  assert.equal(alias, 'next level');
  submit(game, alias.slice(1));
  assert.equal(game.inspect().score, 0);
  submit(game, alias.toUpperCase().replace(/\\s+/g, '-'));
  assert.equal(game.inspect().score, 1);
});

test('second hint shows the first letter of the song title', () => {
  const game = createGame({ random: () => 0 });
  game.cards.find(card => card.dataset.mode === 'emoji').onClick();
  game.elements['hint-btn'].click();
  game.elements['hint-btn'].click();
  assert.equal(game.elements['artist-hint'].textContent, '歌名第一個字母：N');
});

test('home emoji preview comes from the current question bank', () => {
  const game = createGame();
  assert.equal(game.elements['emoji-preview'].textContent, game.inspect().questions.emoji[0].clue);
});

test('answer field asks for the song title accepted by every question', () => {
  assert.match(html, /<label class="sr-only" for="answer-input">輸入歌名<\/label>/);
  assert.match(html, /id="answer-input" autocomplete="off" placeholder="輸入歌名…"/);
  assert.doesNotMatch(html, /輸入歌名或歌手/);
});

test('hint updates are announced to screen readers', () => {
  assert.match(html, /id="artist-hint" aria-live="polite"/);
});

test('reduced-motion preference disables smooth scrolling and transitions', () => {
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /scroll-behavior:\s*auto/);
  assert.match(css, /transition:\s*none!important/);
  assert.match(css, /\.mode-card:hover\{transform:none\}/);
});

test('rotated decorative artwork cannot add horizontal document overflow', () => {
  assert.match(css, /html\{[^}]*overflow-x:\s*clip/);
});

test('stylesheet URL has an incremented version to invalidate stale browser caches', () => {
  assert.match(html, /href="style\.css\?v=5"/);
});

test('mobile footer wraps its feedback link and labels with spacing', () => {
  assert.match(css, /@media\s*\(max-width:\s*480px\)\s*\{footer\{[^}]*flex-wrap:\s*wrap[^}]*gap:\s*8px\s+12px\}footer>\*\{white-space:\s*nowrap\}/);
});

test('small footer text and mode counter separator meet 4.5:1 contrast', () => {
  const luminance = hex => {
    const channels = hex.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16) / 255);
    const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (foreground, background) => {
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  const footer = css.match(/footer\{[^}]*color:(#[0-9a-f]{6})/i)?.[1];
  const separator = css.match(/\.mode-count i\{[^}]*color:(#[0-9a-f]{6})/i)?.[1];
  assert.ok(footer && contrast(footer, '#10101a') >= 4.5);
  assert.ok(separator && contrast(separator, '#10101a') >= 4.5);
});

test('roadmap review item stays scoped to the current question bank', () => {
  assert.match(plan, /審閱目前題庫的線索與答案配對/);
  assert.match(plan, /後續新增題目沿用來源查核流程/);
  assert.doesNotMatch(plan, /審閱目前\s+\d+\s*道題目/);
});

test('every question has valid difficulty and answer aliases', () => {
  const game = createGame();
  for (const questions of Object.values(game.inspect().questions)) {
    const aliasOwners = new Map();
    for (const question of questions) {
      assert.ok(['easy', 'medium', 'hard'].includes(question.difficulty));
      assert.ok(question.answers.length > 0);
      assert.ok(question.answers.every(answer => typeof answer === 'string' && answer.trim()));
      for (const answer of question.answers) {
        const alias = answer.trim().toLocaleLowerCase().replace(/[\s\-_.!?'’]/g, '');
        const owner = aliasOwners.get(alias);
        assert.ok(!owner || owner === question.display, `Ambiguous alias "${answer}" matches ${owner} and ${question.display}`);
        aliasOwners.set(alias, question.display);
      }
    }
  }
});

test('each shuffled round contains every bank question once without mutating the bank', () => {
  const game = createGame({ random: () => 0.42 });
  for (const mode of ['emoji', 'dance', 'mv']) {
    const bankOrder = Array.from(game.inspect().questions[mode], question => question.display);
    const expected = [...bankOrder].sort();
    for (let round = 0; round < 100; round++) {
      game.cards.find(card => card.dataset.mode === mode).onClick();
      const roundOrder = Array.from(game.inspect().roundQuestions, question => question.display);
      assert.equal(roundOrder.length, bankOrder.length);
      assert.equal(new Set(roundOrder).size, bankOrder.length);
      assert.deepEqual([...roundOrder].sort(), expected);
    }
    assert.deepEqual(Array.from(game.inspect().questions[mode], question => question.display), bankOrder);
  }
});

test('dialog traps keyboard focus and returns focus to its opener on Escape', () => {
  const game = createGame();
  const opener = game.cards[0];
  opener.onClick();
  const keydown = game.elements['game-modal'].listeners.keydown[0];

  game.document.activeElement = game.elements['close-modal'];
  let prevented = false;
  keydown({ key: 'Tab', shiftKey: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(game.document.activeElement, game.elements['answer-btn']);

  prevented = false;
  keydown({ key: 'Tab', shiftKey: false, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(game.document.activeElement, game.elements['close-modal']);

  submit(game, game.inspect().currentQuestion.answers[0]);
  assert.equal(game.document.activeElement, game.elements['next-btn']);
  game.document.listeners.keydown({ key: 'Escape' });
  assert.equal(game.elements['game-modal'].hidden, true);
  assert.equal(game.document.activeElement, opener);
});
