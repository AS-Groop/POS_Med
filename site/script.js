// POS Med + M Med tanishtiruv sayti: menyu, surat almashtirish, paydo bo'lish effekti. Tashqi kutubxona yo'q.
document.documentElement.classList.add('js');

// Mobil menyu
const burger = document.getElementById('burger');
const menu = document.getElementById('menu');
const closeMenu = () => {
  menu.classList.remove('open');
  burger.setAttribute('aria-expanded', 'false');
};
burger.addEventListener('click', () => {
  const open = menu.classList.toggle('open');
  burger.setAttribute('aria-expanded', String(open));
});
menu.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
});

// M Med ekranlari: tugma bosilganda surat va izoh almashadi
const img = document.getElementById('mmed-img');
const cap = document.getElementById('mmed-cap');
const tabs = [...document.querySelectorAll('.tabs [role=tab]')];
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    if (tab.getAttribute('aria-selected') === 'true') return;
    for (const t of tabs) t.setAttribute('aria-selected', String(t === tab));
    const next = new Image();
    next.src = `img/${tab.dataset.shot}.jpg`;
    img.classList.add('swap');
    const show = () => {
      img.src = next.src;
      img.alt = `M Med: ${tab.textContent.trim()}`;
      cap.textContent = tab.dataset.cap;
      img.classList.remove('swap');
    };
    next.decode().then(show, show);
  });
}

// Bo'limlar ko'ringanda yumshoq paydo bo'ladi (yonma-yon elementlar navbat bilan)
const items = [...document.querySelectorAll('.reveal')];
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      let n = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.style.setProperty('--d', `${n++ * 70}ms`);
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  for (const el of items) io.observe(el);
} else {
  for (const el of items) el.classList.add('in');
}
