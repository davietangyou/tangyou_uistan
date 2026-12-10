/** Next-clinic date reminder relative to a local calendar day. */
export type DateReminderStatus = 'TODAY' | 'FUTURE' | 'PAST' | 'NONE';

export function normalizeClinicDateYmd(raw: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    const match = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (!match) return '';
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

export function localTodayYmd(now: Date = new Date()): string {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function clinicDateReminder(nextClinicDate: string, now: Date = new Date()): { status: DateReminderStatus; daysDiff: number } {
    let dateReminderStatus: DateReminderStatus = 'NONE';
    let daysDiff = 0;
    const normalized = normalizeClinicDateYmd(nextClinicDate);

    if (normalized) {
        const todayStr = localTodayYmd(now);

        if (normalized === todayStr) {
            dateReminderStatus = 'TODAY';
        } else {
            const targetDate = new Date(normalized + 'T00:00:00');
            const currentDate = new Date(todayStr + 'T00:00:00');
            const diffTime = targetDate.getTime() - currentDate.getTime();
            daysDiff = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (daysDiff > 0) {
                dateReminderStatus = 'FUTURE';
            } else if (daysDiff < 0) {
                dateReminderStatus = 'PAST';
            }
        }
    }

    return { status: dateReminderStatus, daysDiff };
}
