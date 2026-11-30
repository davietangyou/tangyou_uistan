import {useCallback, useState} from 'react';
import {loadLargeFontPreference, persistLargeFontPreference} from '../../domain';

export function useFontPreference() {
    // 7. Accessibility State (老友大字模式 / 護眼大字體色調)
    const [isLargeFont, setLargeFontState] = useState<boolean>(() => loadLargeFontPreference());

    // Hotfix 2026-11-30: write only when the user changes the size, never on
    // mount (writing on mount made the old large default look like a choice).
    const setIsLargeFont = useCallback((value: boolean) => {
        setLargeFontState(value);
        persistLargeFontPreference(value);
    }, []);

    return {isLargeFont, setIsLargeFont};
}
