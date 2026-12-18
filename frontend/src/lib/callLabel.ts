// Human wording for call cards in chats ("Missed video call" instead of "video call no_answer").
export function callLabel(mode?: string, status?: string): string {
    const kind = mode === 'video' ? 'video call' : 'voice call';
    switch (status) {
        case 'ended': return kind.charAt(0).toUpperCase() + kind.slice(1);
        case 'declined': return `Declined ${kind}`;
        case 'no_answer': return `Missed ${kind}`;
        case 'cancelled': return `Cancelled ${kind}`;
        case 'unavailable': return `${kind.charAt(0).toUpperCase() + kind.slice(1)} unavailable`;
        default: return kind.charAt(0).toUpperCase() + kind.slice(1);
    }
}
