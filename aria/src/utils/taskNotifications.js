export function announceTaskUpdate({
    title,
    body,
    desktopNotifications,
    spokenAlerts,
    speakWhenVisible = false,
    rate = 1,
    pitch = 1,
}, browser = globalThis) {
    const isHidden = Boolean(browser.document?.hidden);
    if (!isHidden && !(spokenAlerts && speakWhenVisible)) {
        return { notificationShown: false, speechQueued: false, speechUnavailable: false };
    }

    let notificationShown = false;
    let speechQueued = false;
    let speechUnavailable = false;

    if (isHidden && desktopNotifications && browser.Notification?.permission === 'granted') {
        const notification = new browser.Notification(title, {
            body,
            icon: '/aria-star.png',
            tag: 'aria-task-update',
        });
        notification.onclick = () => {
            browser.focus();
            notification.close();
        };
        notificationShown = true;
    }

    if (spokenAlerts) {
        if (browser.speechSynthesis && browser.SpeechSynthesisUtterance) {
            try { browser.speechSynthesis.cancel?.(); } catch {}
            const utterance = new browser.SpeechSynthesisUtterance(body);
            utterance.rate = rate;
            utterance.pitch = pitch;
            browser.speechSynthesis.speak(utterance);
            speechQueued = true;
        } else {
            speechUnavailable = true;
        }
    }

    return { notificationShown, speechQueued, speechUnavailable };
}
