(function () {
    try {
        var pref = localStorage.getItem('humanhub.theme') || 'system';
        var isDark =
            pref === 'dark' ||
            (pref === 'system' &&
                window.matchMedia &&
                window.matchMedia('(prefers-color-scheme: dark)').matches);
        document.documentElement.classList.toggle('dark', Boolean(isDark));
    } catch (_e) {
        // Ignore storage access failures
    }
})();
