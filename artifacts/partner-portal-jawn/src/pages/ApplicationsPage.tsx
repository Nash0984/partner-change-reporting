// Applications sent from the public Apply page, for the programs this staff member works on. Applications that may be
// due within 7 days come first.
import {useMemo} from 'react';
import {Link} from 'wouter';
import {api, type SubmittedBenefitApplication} from '../api';
import {DateText, ErrorState, Loading, PageIntro} from '../components';
import {caseLink} from '../components/CasePage';
import {expeditedSnapDueDate} from '../expeditedSnap';
import {useRemote} from '../useRemote';
import {ExpeditedSnapDeadline} from './ExpeditedSnap';

const needsLookToday = (application: SubmittedBenefitApplication) =>
  application.screeningResults.some(
    result => result.expeditedServiceCheck?.length,
  );

/** Due dates first, soonest first. Then applications whose 7 day test needs a person. Then the oldest. */
export function inWorkOrder(
  applications: SubmittedBenefitApplication[],
): SubmittedBenefitApplication[] {
  const rank = (application: SubmittedBenefitApplication) =>
    expeditedSnapDueDate(application) ? 0 : needsLookToday(application) ? 1 : 2;
  const when = (application: SubmittedBenefitApplication) =>
    expeditedSnapDueDate(application) ?? application.submittedAt;
  return [...applications].sort(
    (a, b) => rank(a) - rank(b) || when(a).localeCompare(when(b)),
  );
}

export function ApplicationsPage() {
  const remote = useRemote(signal => api.staffApplications(signal), []);
  const applications = useMemo(
    () => inWorkOrder(remote.data?.applications ?? []),
    [remote.data],
  );
  return (
    <>
      <PageIntro
        title="Applications"
        actions={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={remote.reload}
            data-testid="button-refresh-applications"
          >
            Refresh
          </button>
        }
      >
        SNAP that may be due within 7 days comes first. Then the oldest.
      </PageIntro>
      {remote.loading ? (
        <Loading label="Loading applications" />
      ) : remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : applications.length === 0 ? (
        <p data-testid="text-no-applications">
          There are no applications for your programs.
        </p>
      ) : (
        <>
          <div
            className="usa-table-container--scrollable"
            tabIndex={0}
            role="region"
            aria-label="Applications"
          >
            <table
              className="usa-table usa-table--borderless staff-table"
              data-testid="table-incoming-applications"
            >
              <thead>
                <tr>
                  <th scope="col">Applicant</th>
                  <th scope="col">Fast SNAP</th>
                  <th scope="col">Programs</th>
                  <th scope="col">Sent</th>
                </tr>
              </thead>
              <tbody>
                {applications.map(app => (
                  <tr key={app.id} data-testid={`row-application-${app.id}`}>
                    <th scope="row">
                      <Link
                        href={caseLink('/staff/eligibility', app.caseId)}
                        data-testid={`button-load-app-${app.id}`}
                      >
                        {app.applicantName || 'Name not recorded'}
                      </Link>
                      <span className="staff-table__under">
                        Case {app.caseId}
                      </span>
                    </th>
                    <td data-testid={`text-expedited-${app.id}`}>
                      <ExpeditedSnapDeadline application={app} />
                    </td>
                    <td>{app.selectedPrograms.join(', ')}</td>
                    <td>
                      <DateText value={app.submittedAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="usa-hint">
            The 7 day test uses income, cash, rent, utility bills and farm work.
            A household counts the higher of its own utility bills and the
            standard allowance (7 CFR 273.2(i)).
          </p>
        </>
      )}
    </>
  );
}
