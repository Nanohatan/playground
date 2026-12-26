for (const block of document.querySelectorAll('section > pre')) {
  const button = document.createElement('button');
  button.textContent = 'コピー';
  block.before(button);
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(block.textContent);
      button.textContent = 'コピーしました';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(block);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = '選択済み・手動でコピー';
    }
    setTimeout(() => { button.textContent = 'コピー'; }, 2500);
  };
}
