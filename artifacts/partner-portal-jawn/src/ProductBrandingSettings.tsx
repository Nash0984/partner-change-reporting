import {useId, useState} from 'react';
import {useProductBranding} from './ProductBrandingContext';
import {ErrorState, Loading, Notice, Panel} from './components';

export function ProductBrandingSettings({canAdmin}: {canAdmin: boolean}) {
  const {
    jawnWordmarkEnabled,
    productBrandingReady,
    loading,
    saving,
    error,
    refresh,
    saveJawnWordmarkEnabled,
  } = useProductBranding();
  const [savedMessage, setSavedMessage] = useState('');
  const inputId = useId();
  const hintId = useId();

  async function changeEnabled(enabled: boolean) {
    setSavedMessage('');
    try {
      await saveJawnWordmarkEnabled(enabled);
      setSavedMessage('Product branding setting saved.');
    } catch {
      // The shared context presents the server error and keeps the last saved value.
    }
  }

  return (
    <Panel
      title="JAWN product branding"
      subtitle="One setting controls the small JAWN mark in the Community Partner Portal and Benefits Companion."
    >
      {loading && jawnWordmarkEnabled === null ? (
        <Loading label="Loading product branding setting" />
      ) : error && jawnWordmarkEnabled === null ? (
        <ErrorState message={error} retry={refresh} />
      ) : jawnWordmarkEnabled === null ? (
        <ErrorState
          message="The product branding setting was not returned."
          retry={refresh}
        />
      ) : (
        <>
          {canAdmin ? (
            productBrandingReady ? (
              <div className="usa-checkbox">
                <input
                  className="usa-checkbox__input"
                  id={inputId}
                  type="checkbox"
                  checked={jawnWordmarkEnabled}
                  disabled={saving}
                  aria-describedby={hintId}
                  onChange={event =>
                    void changeEnabled(event.currentTarget.checked)
                  }
                />
                <label className="usa-checkbox__label" htmlFor={inputId}>
                  Display the JAWN mark across both apps
                  <span className="usa-hint" id={hintId}>
                    Turn this off to hide only the mark. Product names and
                    access remain unchanged.
                  </span>
                </label>
              </div>
            ) : (
              <Notice tone="info" silent>
                The mark is shown by default. The database update must run
                before an administrator can change this setting.
              </Notice>
            )
          ) : (
            <Notice tone="info" silent>
              The JAWN product mark is{' '}
              {jawnWordmarkEnabled ? 'displayed' : 'hidden'} across both apps.
              Only platform administrators can change this setting.
            </Notice>
          )}
          {saving && <p role="status">Saving the product branding setting…</p>}
          {savedMessage && <p role="status">{savedMessage}</p>}
          {error && <Notice tone="error">{error}</Notice>}
        </>
      )}
    </Panel>
  );
}
