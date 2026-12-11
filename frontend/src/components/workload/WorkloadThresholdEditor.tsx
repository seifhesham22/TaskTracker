import { useState, type ChangeEvent } from 'react';

export interface WorkloadThresholdEditorProps {
  readonly currentThreshold: number;
  readonly onSave?: (value: number) => void;
  readonly onCancel?: () => void;
  readonly isSaving?: boolean;
  readonly saveError?: string | null;
}

/**
 * Workload Threshold Editor Component
 * States:
 * - 02: Edit screen with threshold value input
 * - 04: Saving state (disabled inputs)
 * - Error handling for empty, non-integer, out-of-range values
 */
export function WorkloadThresholdEditor({
  currentThreshold,
  onSave,
  onCancel,
  isSaving,
  saveError,
}: WorkloadThresholdEditorProps) {
  const [thresholdValue, setThresholdValue] = useState<number | ''>(currentThreshold);

  const handleThresholdChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    // Allow empty string for initial render or clearing
    if (value === '') {
      setThresholdValue('');
    } else {
      const numValue = Number(value);
      // Validate range 1-100 before state update to prevent invalid values
      if (numValue < 1) {
        // Keep current value on invalid input
        return;
      }
      if (numValue > 100) {
        setThresholdValue(100); // Cap at max
        return;
      }
      setThresholdValue(numValue);
    }
  };

  const handleSave = () => {
    if (!onSave || thresholdValue === '' || Number.isNaN(thresholdValue)) {
      return;
    }
    onSave(thresholdValue);
  };

  const handleCancel = () => {
    if (onCancel) {
      onCancel();
    }
  };

  return (
    <div className="workload-threshold-editor" data-testid="workload-threshold-editor">
      <fieldset className="workload-threshold-fieldset">
        <legend>Workload Threshold Settings</legend>

        {/* State 02: Edit Screen */}
        {!isSaving && (
          <>
            <div className="workload-threshold-group" data-testid="workload-threshold-input-group">
              <label
                htmlFor="workload-threshold-value"
                className="workload-threshold-label"
              >
                Workload Threshold:
              </label>
              <input
                id="workload-threshold-value"
                type="number"
                min="1"
                max="100"
                value={thresholdValue}
                onChange={handleThresholdChange}
                disabled={isSaving}
                className="workload-threshold-input"
                data-testid="workload-threshold-input"
              />
              <span className="workload-threshold-hint">
                Percentage of max workload (%). Range: 1-100.
              </span>
            </div>

            {/* Validation Error Display */}
            {saveError && (
              <div
                className="workload-threshold-error"
                role="alert"
                data-testid="workload-threshold-error"
              >
                {saveError}
              </div>
            )}

            <div className="workload-threshold-actions">
              {/* State 04: Saving State - buttons are disabled */}
              {!isSaving ? (
                <>
                  <button
                    type="button"
                    className="workload-btn-secondary"
                    onClick={handleCancel}
                    disabled={isSaving}
                    data-testid="workload-threshold-cancel-btn"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="workload-btn-primary"
                    onClick={handleSave}
                    disabled={isSaving}
                    data-testid="workload-threshold-save-btn"
                  >
                    Save Changes
                  </button>
                </>
              ) : (
                <span className="workload-saving-indicator">
                  Saving...
                </span>
              )}
            </div>
          </>
        )}

        {/* Error state would be shown via saveError prop */}
        {!isSaving && saveError && (
          <div
            className="workload-threshold-error-banner"
            role="alert"
            data-testid="workload-threshold-error-banner"
          >
            {saveError}
          </div>
        )}
      </fieldset>
    </div>
  );
}
