function enableCopy(button, text) {
  button.hidden = false;
  let reset;
  button.addEventListener('click', async () => {
    window.clearTimeout(reset);
    const value = text.textContent.trimEnd();
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(value);
      button.textContent = '已复制';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(text);
      selection.removeAllRanges();
      selection.addRange(range);
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { /* Selection remains available for manual copying. */ }
      if (copied) selection.removeAllRanges();
      button.textContent = copied ? '已复制' : '已选中文本，请复制';
    }
    reset = window.setTimeout(() => { button.textContent = '复制示例'; }, 2400);
  });
}

for (const example of document.querySelectorAll('.example')) {
  const code = example.querySelector('code');
  const button = example.querySelector('.copy-button');
  if (code && button) enableCopy(button, code);
}

for (const row of document.querySelectorAll('[aria-labelledby="chapter-8"] tbody tr')) {
  const cell = row.cells[1];
  const text = document.createElement('span');
  text.textContent = cell.textContent.trim();
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy-button table-copy';
  button.textContent = '复制示例';
  button.setAttribute('aria-live', 'polite');
  cell.replaceChildren(text, button);
  enableCopy(button, text);
}

const links = [...document.querySelectorAll('.guide-toc a')];
function markChapter() {
  let active = links[0];
  for (const link of links) {
    const chapter = document.getElementById(link.hash.slice(1));
    if (chapter && chapter.getBoundingClientRect().top <= 110) active = link;
  }
  for (const link of links) {
    if (link === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll', markChapter, { passive: true });
markChapter();
