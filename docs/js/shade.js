// Dark or light, before the page is drawn: as the device has it, or as it was chosen here.
document.documentElement.dataset.js = ''; try { const s = localStorage.getItem('hubShade'); if (s === 'dark' || s === 'light') document.documentElement.dataset.shade = s; } catch { /* as the device has it */ }
