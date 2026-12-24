/**
 * UI-independent domain layer for 糖友導航.
 *
 * Hooks and views should import business rules, record builders, and
 * persistence from here so a future UI refactor can reuse the same contracts
 * without copying localStorage keys or calculation logic.
 */
export { STORAGE_KEYS, storage, readJson, readJsonSafe, writeJson, readString, writeString, removeKey, clearAllStorage } from './storage';
export type { StorageKey } from './storageKeys';
export { emptyProfile, loadProfileFromStorage, persistProfile, toggleConditionOnProfile, mergeSavedDoctorQuestions, profileWithHeight, profileWithWeight, profileWithWeightUnit, updateConditionDetail } from './profile';
export { emptyGlucoseDraft, loadGlucoseRecords, persistGlucoseRecords, sortGlucoseRecords, buildGlucoseRecord } from './glucose';
export type { NewGlucoseDraft, BuildGlucoseResult } from './glucose';
export { loadHbA1cRecords, persistHbA1cRecords, sortHbA1cRecords, buildHbA1cRecord } from './hba1c';
export { calculateBmi } from './bmi';
export { EXERCISE_TYPE_OPTIONS, calculateExerciseFromHabits } from './exercise';
export { loadLargeFontPreference, persistLargeFontPreference } from './font';
export { applyDataEpoch, DATA_EPOCH } from './dataEpoch';
export { loadChatMessages, persistChatMessages, clearChatMessages } from './chatMessages';
export { loadReminders, persistReminders, loadTakenLogs, persistTakenLogs, autoTriggeredStorageKey, hasAutoTriggered, markAutoTriggered } from './reminders';
export { toggleNextClinicQuestionOnProfile, addSavedDoctorQuestion, deleteSavedDoctorQuestion, deleteQuestionByText, editSavedDoctorQuestion, editQuestionByText, saveNextClinicDate, saveNextClinicDetails, addNextClinicQuestion, completeClinicVisitQuestions } from './questions';
export { timeOfDayGreeting, personalGreeting } from './greeting';
export { clinicDateReminder } from './clinicDate';
export type { DateReminderStatus } from './clinicDate';
export { loadClinicStatus, persistClinicStatus, loadMicOffset, persistMicOffset, loadSetupState, persistSetupState, loadProfileUi, persistProfileUi } from './uiState';
export type { ClinicStatus, MicOffset, SetupState, ProfileUi, LivingArrangement } from './uiState';
export {
    SYNC_STORAGE_KEYS,
    ACCOUNT_SCOPED_STORAGE_KEYS,
    PROTECTED_DEVICE_KEYS,
    generateUuidV4,
    isUuidV4,
    ensureDeviceId,
    loadSyncMeta,
    saveSyncMeta,
    loadSyncOutbox,
    saveSyncOutbox,
    loadLocalDelta,
    saveLocalDelta,
    clearSyncTrackingKeys,
    isBackupNudgeDismissed,
    dismissBackupNudge,
    getAgreedPrivacyVersion,
    setAgreedPrivacyVersion,
    setRemoteWipeNotice,
    consumeRemoteWipeNotice,
} from './syncStorage';
export type {
    SyncStorageKey,
    WriteSource,
    SyncStateKind,
    SyncMeta,
    SyncOutboxOp,
    LocalFieldDelta,
    LocalDelta,
} from './syncStorage';
export { localStore, type RemoteApplyArea } from './localStore';

export { exportLocalBackupPayload, parseAndValidateLocalBackup, restoreLocalBackup, buildLocalBackupFilename, type LocalBackupPayload, type LocalBackupSummary } from './localBackup';
