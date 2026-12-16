document.querySelectorAll('.attendance-menu a, .attendance-account').forEach(link => {
  link.addEventListener('click', () => {
    if (link.hash === '#role') document.querySelector('#role').open = true;
    const menu = link.closest('.attendance-menu');
    if (menu) menu.open = false;
  });
});
document.addEventListener('keydown', event => {
  const menu = document.querySelector('.attendance-menu[open]');
  if (event.key === 'Escape' && menu) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});
