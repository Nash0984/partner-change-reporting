// Every program the portal can check, with the agency and rule behind each. Reference, so it stays closed until asked for.
import {useState} from 'react';
import {
  staffHasProgramAccess,
  type EligibilityCatalogResponse,
  type StaffUser,
} from '../api';
import {Check, Field, breakAfter} from '../components';
import {jurisdictionName} from '../components/eligibilityWords';
import {nameInWords} from '../components/RecordDetails';

export function ProgramCatalogDetails({
  catalog,
  user,
  onRefresh,
  onCheck,
}: {
  catalog: EligibilityCatalogResponse;
  user: StaffUser;
  onRefresh: () => void;
  /** Left out while the case has no facts to check. */
  onCheck?: (programCode: string) => void;
}) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [mineOnly, setMineOnly] = useState(user.role !== 'admin');
  const categories = [
    ...new Set(catalog.programs.map(program => program.category)),
  ].sort((a, b) => a.localeCompare(b));
  const wanted = text.trim().toLowerCase();
  const shown = catalog.programs.filter(
    program =>
      (!mineOnly || staffHasProgramAccess(user, program.key)) &&
      (!category || program.category === category) &&
      [
        program.code,
        program.label,
        program.fullName,
        program.agency,
        program.jurisdictionScope,
        jurisdictionName(program.jurisdictionScope, catalog.jurisdictions),
      ].some(value => value.toLowerCase().includes(wanted)),
  );
  return (
    <details data-testid="panel-program-catalog">
      <summary>Programs and their rules ({catalog.programCount})</summary>
      <div className="answer-grid">
        <Field
          label="Find a program"
          hint="By program, agency or jurisdiction name."
        >
          <input
            value={text}
            onChange={e => setText(e.target.value)}
            data-testid="input-catalog-filter"
          />
        </Field>
        <Field label="Type">
          <select
            value={category}
            onChange={e => setCategory(e.target.value)}
            data-testid="select-catalog-category"
          >
            <option value="">All types</option>
            {categories.map(item => (
              <option key={item} value={item}>
                {nameInWords(item)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {user.role !== 'admin' && (
        <Check
          checked={mineOnly}
          onChange={e => setMineOnly(e.target.checked)}
          data-testid="checkbox-catalog-assigned-only"
        >
          Show only programs assigned to me
        </Check>
      )}
      <div className="catalog-count">
        <p role="status" data-testid="text-catalog-count">
          {shown.length === 1
            ? '1 program shown.'
            : `${shown.length} programs shown.`}{' '}
          Rules version {catalog.rulePackageVersion}.
        </p>
        <button
          type="button"
          className="usa-button usa-button--unstyled"
          onClick={onRefresh}
          data-testid="button-refresh-catalog"
        >
          Refresh
        </button>
      </div>
      {shown.length === 0 ? (
        <p>No program matches. Change the words or the type.</p>
      ) : (
        <div
          className="usa-table-container--scrollable"
          tabIndex={0}
          role="region"
          aria-label="Programs and their rules"
        >
          <table
            className="usa-table usa-table--borderless staff-table"
            data-testid="table-program-catalog"
          >
            <thead>
              <tr>
                <th scope="col">Program</th>
                <th scope="col">Agency</th>
                <th scope="col">Rule</th>
                <th scope="col">Your access</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(program => (
                <tr
                  key={program.code}
                  data-testid={`row-program-${program.code}`}
                >
                  <th scope="row">
                    <strong>{breakAfter(program.label, '/')}</strong>
                    {program.fullName !== program.label && (
                      <span className="staff-table__under">
                        {program.fullName}
                      </span>
                    )}
                  </th>
                  <td>
                    {program.agency}
                    <span className="staff-table__under">
                      {jurisdictionName(
                        program.jurisdictionScope,
                        catalog.jurisdictions,
                      )}
                    </span>
                  </td>
                  <td>{breakAfter(program.authority, '_')}</td>
                  <td>
                    {!staffHasProgramAccess(user, program.key) ? (
                      'Not assigned to you'
                    ) : onCheck ? (
                      <button
                        type="button"
                        className="usa-button usa-button--unstyled"
                        onClick={() => onCheck(program.code)}
                        data-testid={`button-screen-program-${program.code}`}
                      >
                        Check this case
                        <span className="usa-sr-only">
                          {' '}
                          for {program.label}
                        </span>
                      </button>
                    ) : (
                      'Assigned to you'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
