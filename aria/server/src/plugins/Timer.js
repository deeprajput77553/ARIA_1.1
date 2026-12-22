// src/plugins/Timer.js
// Countdown timer plugin

import { triggerManager } from '../core/TriggerManager.js';

export default {
    name:        'timer',
    description: 'Sets a countdown timer in minutes and fires a notification when done. Params: { minutes: number, message?: string }',
    schema: {
        minutes: { type: 'number', required: true, description: 'Number of minutes for the countdown' },
        message: { type: 'string', required: false, description: 'Optional reminder message when timer completes' }
    },
    execute({ minutes, message }) {
        const mins = parseFloat(minutes);
        if (isNaN(mins) || mins <= 0) return 'x Timer: invalid minutes value.';
        const ms = mins * 60 * 1000;
        const note = (typeof message === 'string' && message.trim())
            ? message.trim()
            : `Timer finished (${mins} minute${mins === 1 ? '' : 's'})!`;
        const trigger = triggerManager.scheduleTimeTrigger({
            delayMs: ms,
            actionType: 'notification',
            message: note,
            label: `Timer (${mins}m): ${note}`,
        });
        return `> Timer started for ${mins} minute(s) (${trigger.id}). You'll be notified when it's up.`;
    }
};
