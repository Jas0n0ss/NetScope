/* Applies the saved or system theme before first paint (kept external so the CSP needs no inline script). */
(function () {
  try {
    var stored = localStorage.getItem('netscope.v2.theme');
    var mode = stored === 'dark' || stored === 'light' ? stored : 'system';
    var resolved = mode === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : mode;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'light' ? '#f2f2f7' : '#000000');
  } catch (error) {}
})();
