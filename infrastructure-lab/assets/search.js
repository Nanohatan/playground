function searchSections(rows, query) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return rows.flatMap(row => {
    const title = row.title.toLowerCase();
    const body = row.text.toLowerCase();
    if (!terms.every(term => title.includes(term) || body.includes(term))) return [];
    const offset = Math.max(0, body.indexOf(terms[0]) - 36);
    const snippet = (offset ? '…' : '') + row.text.slice(offset, offset + 130)
      + (row.text.length > offset + 130 ? '…' : '');
    return [{ ...row, snippet, score: terms.filter(term => title.includes(term)).length }];
  }).sort((a, b) => b.score - a.score);
}

function setupSearch() {
  const form = document.querySelector('#search');
  const input = form.querySelector('input');
  const status = form.querySelector('output');
  const list = form.querySelector('#matches');
  form.hidden = false;
  let rows;
  function render() {
    list.replaceChildren();
    if (!rows) return;
    const results = searchSections(rows, input.value);
    status.textContent = input.value.trim() ? results.length + ' 件' : '';
    for (const row of results) {
      const link = document.createElement('a');
      link.href = '/' + row.url;
      const heading = document.createElement('strong');
      heading.textContent = row.title === row.chapter ? row.title : row.chapter.slice(0, 2) + '　' + row.title;
      link.append(heading, document.createTextNode(row.snippet));
      list.append(link);
    }
  }
  input.addEventListener('input', render);
  form.addEventListener('submit', event => {
    event.preventDefault();
    list.querySelector('a')?.click();
  });
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !event.metaKey && !event.ctrlKey && event.target !== input) {
      event.preventDefault();
      input.focus();
    }
  });
  fetch('/search.json').then(response => {
    if (!response.ok) throw Error();
    return response.json();
  }).then(data => {
    rows = data;
    render();
  }).catch(() => {
    status.textContent = '検索データを取得できませんでした。サーバーの起動状態を確認してください。';
  });
}

setupSearch();

const menu = document.querySelector('#menu');
const chapters = document.querySelector('#chapters');
function toggleMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  chapters.classList.toggle('open', open);
}
menu.addEventListener('click', () => toggleMenu(!chapters.classList.contains('open')));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && chapters.classList.contains('open')) {
    toggleMenu(false);
    menu.focus();
  }
});
