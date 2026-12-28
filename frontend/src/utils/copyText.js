/** Puts text on the clipboard. False when the browser will not let it. */
export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch { /* Blocked, or the page is not on https. The old way still works there. */ }
    const box = document.createElement('textarea');
    box.value = text;
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* copied stays false */ }
    box.remove();
    return copied;
}
