import { FailureAlert, WatchBadge } from './printers/FailureWatch';
import type { Watch } from './printers/FailureWatch';
import { SpoolSelect } from './components/SpoolSelect';
export { default as testI18n } from './i18n';
export { supportsFilePreview, createFilePreview } from './components/FileDrop';
import { renderToStaticMarkup } from 'react-dom/server';
import { TimelineList, type TimelineEvent } from './requests/RequestTimeline';
import { FinalCosts, type FinalCost } from './requests/RequestForecast';
import { ClosingView, type Closing } from './jobs/ClosingPanel';
import { RequestCard } from './components/RequestCard';
import type { RequestItem, User } from './types';
import { ActivityTable, Pagination, EntryDetails } from './finance/StatementEntries';
import type { ActivityOrder } from './finance/StatementEntries';
import type { Entry } from './finance/types';
import { SettingsTabs } from './components/SettingsTabs';
import { OwnershipTable } from './finance/PrinterAssets';
export { BUILT_IN_CATEGORIES, categoryName, expenseText } from './finance/labels';
import { StatementPage } from './finance/StatementPage';
import { SpoolDialog, type InventorySpool } from './spools/SpoolDialog';
import { FilamentDetails } from './spools/FilamentDetails';
import { FilamentInventory } from './spools/FilamentInventory';
import { SpoolDetails, SpoolStock } from './spools/SpoolDetails';
import { SpoolsPage } from './spools/SpoolsPage';
import { ExpenseDialog, parseAmount } from './finance/ExpenseDialog';
export { parseAmount };
import { Panel } from './components/Panel';
import { Card } from './components/Card';
import { Button } from './components/Button';
import { TimelapseCard, TimelapsesPage } from './timelapses/TimelapsesPage';
import type { Timelapse } from './timelapses/TimelapsesPage';
import { PrinterCard } from './printers/PrintersPage';
import { SlotRow } from './printing/PrintDialog';
export { shortageDetails } from './printing/PrintDialog';
import { FileDialog } from './printing/PrinterFilesDialog';
export { filterJobs, summarizeJobs, periodStart } from './jobs/model';
import { PastPrintDialog } from './jobs/PastPrintDialog';
export { canMoveTo } from './library/dragging';
export { fuzzyMatch } from './library/fuzzy';
export { exactFirst, selectItems, groupItems, sortGroups, sliceSummary, bytes as fileSize } from './library/types';
import { FolderDialog, MoveDialog, RenameDialog, TagDialog } from './library/LibraryDialogs';
import { LibraryRow } from './library/LibraryRows';
import { MotionPanel } from './control/MotionPanel';
import { ThermalPanel } from './control/ThermalPanel';
import { FilamentPanel } from './control/FilamentPanel';
import { PrinterDialog } from './settings/PrinterSettings';
import { HomeAssistantForm, type HomeAssistantInfo } from './settings/HomeAssistantPage';
import { HomeActionsForm, type HomeActionsInfo } from './settings/HomeActionsForm';
import { CameraEmpty } from './camera/CameraEmpty';
import { PowerControls, PowerOffDialog, type PowerPrinter } from './printers/PowerControls';
import { RollDialog } from './dialogs/SharedDialogs';
import { SliceDialog } from './dialogs/SliceDialog';
import { App, Header, StatusLine } from './App';
import { PermissionGroup } from './account/PermissionsEditor';
export { describeChange } from './account/PermissionsEditor';
import { GROUPS } from '../lib/permissions';
import type { Claims, Permissions } from '../lib/permissions';
export { frameBounds } from './control/CameraPanel';
export { timeline, frameOf } from './camera/timeline';
export { clockTime, layoutFor } from './camera/CameraOverlay';
import { HoverCard, LayerPanel } from './camera/CameraOverlay';
import type { OverlayPrinter } from './camera/CameraOverlay';
import { timeline as makeTimeline } from './camera/timeline';
import type { LayerInfo } from './camera/timeline';
import type { Spool } from './control/types';
import { UploadProgress } from './components/UploadProgress';
export { findPeople } from './components/PersonPicker';
export { isOutsideDialog } from './components/Modal';
export { moveQueueItem } from './queue/ApprovedQueue';
export { dropIndex } from './components/Reorder';
import { ApprovedQueue } from './queue/ApprovedQueue';
import type { QueueItem } from './types';
import { NewRequestDialog } from './requests/NewRequestDialog';

import { RequestList } from './requests/RequestList';
export function renderRequestList(items: RequestItem[], user: User) {
  return renderToStaticMarkup(<RequestList items={items} user={user} refresh={async () => {}} notify={() => {}} />);
}

export { drafts as requestDrafts } from './components/RequestCard';

export function renderRequest(item: RequestItem, user: User) {
  return renderToStaticMarkup(<RequestCard item={item} user={user} refresh={async () => {}} notify={() => {}} />);
}

export function renderEntryDetails(row: Entry) {
  return renderToStaticMarkup(<EntryDetails row={row} />);
}

export function renderActivity(entries: Entry[], offset: number, hasNext: boolean, sort?: ActivityOrder) {
  return renderToStaticMarkup(
    <>
      <ActivityTable entries={entries} sort={sort} setSort={() => {}} />
      <Pagination label="Account activity pages" offset={offset} hasNext={hasNext} onChange={() => {}} />
    </>
  );
}

export function renderExpenseDialog(users: User[]) {
  return renderToStaticMarkup(<ExpenseDialog initialPartners={users} close={() => {}} registered={() => {}} />);
}

export function renderAtoms() {
  return renderToStaticMarkup(
    <Panel className="sample" aria-label="Example">
      <Panel.Header>
        <Panel.Title>Title</Panel.Title>
        <Panel.Description>Details</Panel.Description>
      </Panel.Header>
      <Card className="item">
        <Button variant="primary" size="small">
          Open
        </Button>
      </Card>
    </Panel>
  );
}

export const renderHomeActions = (info: HomeActionsInfo, printers: { id: string; name: string }[]) =>
  renderToStaticMarkup(<HomeActionsForm info={info} printers={printers} />);
export const renderPower = (printer: PowerPrinter, user: User) =>
  renderToStaticMarkup(<PowerControls printer={printer} user={user} />);
export { powerPhase, WAKING_MS, GREETING_MS } from './printers/power-phase';
export { powerMessages } from './camera/CameraEmpty';
export const renderCameraEmpty = (printer: PowerPrinter) =>
  renderToStaticMarkup(<CameraEmpty printer={printer} onReload={async () => true} />);
export const renderPowerOff = (printer: PowerPrinter, user: User) =>
  renderToStaticMarkup(
    <PowerOffDialog printer={printer} user={user} busy={false} error="" onClose={() => {}} onPick={() => {}} />
  );
export function renderHomeAssistant(info: HomeAssistantInfo) {
  return renderToStaticMarkup(<HomeAssistantForm info={info} saved={() => {}} />);
}

export function renderTimelapses() {
  return renderToStaticMarkup(<TimelapsesPage />);
}
export const renderTimelapse = (item: Timelapse) =>
  renderToStaticMarkup(<TimelapseCard item={item} play={() => {}} remove={() => {}} />);

export function renderPrinter(user: User, state: Partial<Parameters<typeof PrinterCard>[0]['printer']> = {}) {
  return renderToStaticMarkup(
    <PrinterCard
      printer={{
        id: 'sim',
        name: 'Simulated printer',
        type: 'mock',
        status: 'printing',
        online: true,
        capabilities: { pause: true, cancel: true },
        job: { file: 'part.gcode', progress: 35 },
        ...state,
      }}
      user={user}
    />
  );
}

export function renderSlot() {
  return renderToStaticMarkup(
    <SlotRow
      color={{ index: 0, color: [0, 0, 0], material: 'PLA', slot: 1 }}
      slots={[
        {
          index: 1,
          color: [255, 255, 255],
          type: 'PETG',
          ready: false,
          roll: { material: 'PLA', color: [255, 255, 255], brand: null, remainingGrams: 500, id: 'x' },
        },
      ]}
      selected="1"
      change={() => {}}
    />
  );
}

export function renderPrinterFiles() {
  return renderToStaticMarkup(<FileDialog request={{ printerId: 'sim', printerName: 'Simulator' }} close={() => {}} />);
}

export function renderPastPrintDialog() {
  return renderToStaticMarkup(
    <PastPrintDialog
      jobs={[]}
      printers={[{ id: 'sim', name: 'Simulator', online: true, status: 'idle' }]}
      close={() => {}}
      added={() => {}}
    />
  );
}

export function renderLibraryDialogs() {
  const item = { id: 'one', name: 'model.stl', addedAt: 0, tags: ['PLA'] },
    close = () => {};
  return {
    rename: renderToStaticMarkup(<RenameDialog item={item} close={close} />),
    move: renderToStaticMarkup(<MoveDialog item={item} items={[]} folders={['Parts']} close={close} done={close} />),
    tag: renderToStaticMarkup(<TagDialog item={item} items={[]} close={close} />),
    folder: renderToStaticMarkup(<FolderDialog existing={null} folder="Parts" close={close} saved={close} />),
  };
}

export { inScope, splitTests } from './library/types';
import type { LibraryItem } from './library/types';
import { VersionEntry } from './library/VersionsDialog';
export const renderVersion = (props: Pick<Parameters<typeof VersionEntry>[0], 'item' | 'version'>) =>
  renderToStaticMarkup(<VersionEntry {...props} busy={false} restore={() => {}} pin={() => {}} />);
import { ShareFields } from './library/ShareDialog';
export const renderShare = (props: Omit<Parameters<typeof ShareFields>[0], 'change'>) =>
  renderToStaticMarkup(<ShareFields {...props} change={() => {}} />);

import { SendDialog } from './library/SendDialog';
import { LibrarySidebar } from './library/LibrarySidebar';
import { FileDetails } from './library/DetailsPanel';
import { ActivityList } from './library/Activity';
import type { ActivityEvent } from './library/Activity';
import type { FileContext } from './library/fileActions';
import { NewButton } from './library/NewButton';
import { noInfo } from './library/folders';
export { changeTags } from './library/BulkActions';
export const renderSend = (props: Pick<Parameters<typeof SendDialog>[0], 'item' | 'printers'>) =>
  renderToStaticMarkup(<SendDialog {...props} close={() => {}} sent={() => {}} />);
export const renderSidebar = (
  props: Pick<Parameters<typeof LibrarySidebar>[0], 'items' | 'folders' | 'scope' | 'folder' | 'canFolder'> &
    Partial<Pick<Parameters<typeof LibrarySidebar>[0], 'info' | 'canShare'>>
) =>
  renderToStaticMarkup(
    <LibrarySidebar
      {...props}
      id="places"
      open
      seesAll={false}
      go={() => {}}
      move={() => {}}
      create={() => {}}
      menu={() => {}}
      actions={() => (props.canShare ? [{ label: 'Share folder…' }] : [{ label: 'Open' }])}
    />
  );
const nothing = () => {};
const fileContext: FileContext = {
  items: [],
  printers: [{ id: 'sim', name: 'Simulator', online: true, status: 'idle', capabilities: { files: true } }],
  slicer: { available: false, printers: [] },
  details: nothing,
  edit: nothing,
  versions: nothing,
  link: nothing,
  request: nothing,
  send: nothing,
  report: nothing,
};
export const renderFileDetails = (item: LibraryItem) =>
  renderToStaticMarkup(
    <FileDetails
      tab="details"
      setTab={nothing}
      item={item}
      context={fileContext}
      info={noInfo}
      openPlace={nothing}
      close={nothing}
    />
  );
export { activityText } from './library/Activity';
export { accepted, inProjectOf, uploadFolder } from './library/uploads';
export { isProject, placeIn } from './library/folders';
export const renderLibraryActivity = (events: ActivityEvent[]) =>
  renderToStaticMarkup(<ActivityList events={events} />);
export const renderNewButton = (upload: boolean, actions: string[]) =>
  renderToStaticMarkup(
    <NewButton upload={upload ? nothing : undefined} actions={actions.map((label) => ({ label, run: nothing }))} />
  );
export function renderLibraryRow(more: Partial<LibraryItem> = {}, row: Partial<Parameters<typeof LibraryRow>[0]> = {}) {
  return renderToStaticMarkup(
    <table>
      <tbody>
        <LibraryRow
          item={{
            id: 'one',
            name: 'part.gcode',
            addedAt: 0,
            fits: { sim: { ok: false, reason: 'was sliced for another printer' } },
            ...more,
          }}
          context={fileContext}
          tags={new Set()}
          toggleTag={() => {}}
          menu={() => {}}
          {...row}
        />
      </tbody>
    </table>
  );
}

export function renderControlPanels(status: string, readOnly: boolean) {
  const printer = {
    id: 'sim',
    name: 'Simulator',
    status,
    online: true,
    capabilities: {
      control: { jog: true, temps: ['nozzle', 'bed'], limits: { nozzle: 280, bed: 100 }, fans: ['part'] },
    },
    temps: { nozzle: { cur: 25, target: 0 }, bed: { cur: 23, target: 0 } },
    fans: { part: 20 },
  };
  return renderToStaticMarkup(
    <>
      <MotionPanel printer={printer} send={async () => {}} readOnly={readOnly} />
      <ThermalPanel printer={printer} send={async () => {}} readOnly={readOnly} />
      <FilamentPanel printer={printer} spools={[]} readOnly={readOnly} refresh={() => {}} />
    </>
  );
}

export function renderPrinterSettingsDialog() {
  return renderToStaticMarkup(
    <PrinterDialog
      printer={{ id: 'sim', name: 'Simulator', type: 'mock', tokenSet: true }}
      types={[
        {
          type: 'mock',
          label: 'Simulator',
          fields: [{ key: 'token', label: 'API key', type: 'password', required: true }],
        },
      ]}
      machines={[]}
      close={() => {}}
      saved={() => {}}
    />
  );
}

export function renderRollDialog() {
  return renderToStaticMarkup(
    <RollDialog
      request={{
        mode: 'new',
        state: { id: 'sim', name: 'Simulator', online: true, status: 'idle' },
        slot: { index: 0, ready: true, single: true },
      }}
      close={() => {}}
    />
  );
}

export function renderSliceDialog() {
  return renderToStaticMarkup(
    <SliceDialog model={{ id: 'model', name: 'test.stl', kind: 'model', addedAt: 0 }} close={() => {}} />
  );
}

export { userSections } from './account/UserEditPage';
import { UserNav } from './account/UserEditPage';
export const renderUserNav = (props: Parameters<typeof UserNav>[0]) => renderToStaticMarkup(<UserNav {...props} />);
import { SessionsTable } from './account/SessionsTable';
import type { Session } from './account/SessionsTable';
export const renderSessions = (sessions: Session[]) =>
  renderToStaticMarkup(<SessionsTable sessions={sessions} signOut={() => {}} />);

export function renderPermissionGroups(claims: Claims, base: Claims = claims) {
  return renderToStaticMarkup(
    <>
      {GROUPS.map((group) => (
        <PermissionGroup
          key={group.id}
          group={group}
          claims={claims}
          base={base}
          change={() => {}}
          toggleAll={() => {}}
        />
      ))}
    </>
  );
}

export function renderHeader(role: User['role'], view: string, permissions?: Permissions) {
  return renderToStaticMarkup(
    <Header
      view={view}
      state={{
        user: { id: 'user', username: 'alex', role, locale: 'en', permissions },
        hub: { version: '1.0.0' },
        slicer: null,
        live: true,
      }}
    />
  );
}

export const renderStatusLine = (
  props: Partial<Parameters<typeof StatusLine>[0]> & { hub?: object; slicer?: object }
) =>
  renderToStaticMarkup(
    <StatusLine
      summary="2 printers"
      view="printers"
      printers={[]}
      {...props}
      state={
        {
          user: { id: 'user', username: 'alex', role: 'admin', locale: 'en' },
          hub: { version: '1.0.0', ...props.hub },
          slicer: props.slicer || null,
          live: true,
        } as Parameters<typeof StatusLine>[0]['state']
      }
    />
  );

export function renderUploadProgress() {
  return renderToStaticMarkup(<UploadProgress value={{ percent: 42, message: 'Uploading model.stl… 42%' }} />);
}

export function renderApp() {
  return renderToStaticMarkup(<App />);
}

import { PageHeader } from './components/PageHeader';
export { cutEdges } from './components/SettingsTabs';
export const renderPageHeader = (props: Parameters<typeof PageHeader>[0]) =>
  renderToStaticMarkup(<PageHeader {...props} />);

export function renderQueue(items: QueueItem[], canReorder: boolean, pendingId: string | null = null) {
  return renderToStaticMarkup(
    <ApprovedQueue
      items={items}
      canReorder={canReorder}
      pendingId={pendingId}
      disabled={!!pendingId}
      onDrop={() => {}}
    />
  );
}

import { QueueActions } from './queue/QueueActions';
export const renderWithdraw = (item: QueueItem, user: User) =>
  renderToStaticMarkup(<QueueActions item={item} user={user} disabled={false} withdraw={() => {}} />);

export function renderNewRequestDialog() {
  return renderToStaticMarkup(<NewRequestDialog close={() => {}} created={() => {}} />);
}

export function renderSlotProblem(material: string | null, ready: boolean, reported: string) {
  return renderToStaticMarkup(
    <SlotRow
      color={{ index: 0, color: [0, 0, 0], material: 'PLA', slot: 1 }}
      slots={[
        {
          index: 1,
          color: [0, 0, 0],
          type: reported,
          ready,
          roll: material === null ? null : { id: 'test', material, color: [0, 0, 0], brand: null, remainingGrams: 500 },
        },
      ]}
      selected="1"
      change={() => {}}
    />
  );
}

import { PendingUsage } from './spools/PendingUsage';
export { search } from './components/SearchPicker';
export const renderPendingUsage = (props: Omit<Parameters<typeof PendingUsage>[0], 'busy' | 'confirm'>) =>
  renderToStaticMarkup(<PendingUsage {...props} busy={false} confirm={() => {}} />);
export { reserveShares, usedBy } from './spools/SpoolReserves';
export const renderSpoolStock = (spool: InventorySpool) => renderToStaticMarkup(<SpoolStock spool={spool} />);
export const renderSpoolsPage = () => renderToStaticMarkup(<SpoolsPage />);

export function renderStatementControls(users: User[]) {
  return {
    settings: renderToStaticMarkup(<SettingsTabs current="settings" />),
    statement: renderToStaticMarkup(<StatementPage />),
    spool: renderToStaticMarkup(<SpoolDialog users={users} close={() => {}} registered={() => {}} />),
  };
}

export function renderOwnershipTable(users: User[], weights: string[]) {
  const owners = weights.map((weight, index) => ({ ...users[index], weight }));
  return renderToStaticMarkup(
    <OwnershipTable
      users={users}
      asset={{ id: '1', name: 'Printer', revision: 1, owners }}
      onSaved={() => {}}
      onBlocked={() => {}}
    />
  );
}

export function renderSpoolDetails(
  spool: InventorySpool,
  report: Parameters<typeof SpoolDetails>[0]['report'] = { reserves: [], totals: [] }
) {
  return renderToStaticMarkup(
    <SpoolDetails spool={spool} users={[]} reload={() => {}} report={report} saved={() => {}} />
  );
}

export function renderInventory(inventory: InventorySpool[]) {
  return renderToStaticMarkup(
    <FilamentInventory inventory={inventory} saved={() => {}}>
      {(s) => <div key={s.id}>#{s.id}</div>}
    </FilamentInventory>
  );
}

export function renderFilamentDetails(filament: InventorySpool['filament']) {
  return renderToStaticMarkup(<FilamentDetails filament={filament} saved={() => {}} />);
}

export function renderInlineContributions(spool: InventorySpool, users: User[]) {
  return renderToStaticMarkup(
    <SpoolDialog
      users={users}
      link={spool}
      existing={{ spool: spool.id, revision: 1, cents: 1000, shares: null }}
      registered={() => {}}
      close={() => {}}
    />
  );
}

export { buildRule, readRule, describeSchedule, sortPlans, sortRecords } from './maintenance/model';
import { PlanTable } from './maintenance/MaintenancePage';
import type { Plan } from './maintenance/model';
export function renderPlanTable(plans: Plan[], selected?: string, details?: string) {
  return renderToStaticMarkup(<PlanTable plans={plans} selected={selected} details={details} />);
}
export function renderPlanActions(plans: Plan[], completing: Record<string, 'checked' | 'leaving'> = {}) {
  const actions = { complete: () => {}, act: () => {} };
  return renderToStaticMarkup(<PlanTable plans={plans} actions={actions} completing={completing} />);
}
import { NoticeRow } from './notifications/NotificationBell';
import type { Notice } from './notifications/NotificationBell';
export function renderNotice(notice: Notice, today: string) {
  return renderToStaticMarkup(<NoticeRow notice={notice} today={today} act={() => {}} />);
}
import { Recipients } from './maintenance/PlanDialog';
import { ColorPreview } from './components/Avatar';
export { initials, textOn, userColor } from './components/Avatar';
export function renderColorPreview(username: string) {
  return renderToStaticMarkup(<ColorPreview username={username} />);
}
export function renderRecipients(owners: string[], recipients: string[] | null) {
  const people = ['Ana Lima', 'bruno'].map((username, i) => ({ id: String(i), username }));
  return renderToStaticMarkup(<Recipients people={people} owners={owners} recipients={recipients} change={() => {}} />);
}
import { PushDialog } from './notifications/PushPrompt';
export function renderPushDialog(waiting: boolean) {
  const nothing = () => {};
  return renderToStaticMarkup(<PushDialog waiting={waiting} error="" yes={nothing} no={nothing} configure={nothing} />);
}
import { EventTable } from './notifications/NotificationSettings';
import type { Pref } from './notifications/NotificationSettings';
export function renderEvents(prefs: Pref[]) {
  return renderToStaticMarkup(<EventTable prefs={prefs} busy={false} save={() => {}} />);
}

export function renderCameraOverlay(
  printer: OverlayPrinter,
  info: LayerInfo | null,
  point: number,
  now: number,
  spools: Spool[] = [],
  layout: 'wide' | 'short' | 'tall' = 'wide'
) {
  const line = makeTimeline(info, printer.job!, now);
  return {
    card: renderToStaticMarkup(<HoverCard id={printer.id} info={info} line={line} point={point} now={now} />),
    panel: renderToStaticMarkup(
      <LayerPanel printer={printer} info={info} line={line} spools={spools} now={now} layout={layout} shown />
    ),
  };
}

import { SegmentedControl } from './components/SegmentedControl';
export function renderSegmented(value: string) {
  const options = ['a', 'b', 'c'].map((id) => ({ id, label: id.toUpperCase() }));
  return renderToStaticMarkup(<SegmentedControl label="View" options={options} value={value} onChange={() => {}} />);
}

import { ControlTabs } from './control/ControlTabs';
export function renderControlTabs(current: 'move' | 'filament') {
  const sections = [
    { id: 'move' as const, label: 'Move' },
    { id: 'filament' as const, label: 'Filament' },
  ];
  return renderToStaticMarkup(<ControlTabs sections={sections} current={current} onSelect={() => {}} />);
}
export { accessChange, moveWarning, folderWarning } from './library/folders';
export { spaceText } from './library/Space';
import { StorageMeter } from './library/Space';
export const renderStorage = (props: Parameters<typeof StorageMeter>[0]) =>
  renderToStaticMarkup(<StorageMeter {...props} />);

export { mayStop } from './permissions';
export function renderTimeline(events: TimelineEvent[]) {
  return renderToStaticMarkup(<TimelineList events={events} />);
}
export function renderClosing(data: Closing) {
  return renderToStaticMarkup(<ClosingView data={data} save={() => {}} />);
}
export function renderFinalCosts(list: FinalCost[]) {
  return renderToStaticMarkup(<FinalCosts list={list} />);
}
export { suggestUsername } from './account/suggestUsername';
import { SpoolUsage } from './spools/SpoolUsage';
export {
  describeCharges,
  everyCharge,
  findCharges,
  groupCharges,
  sortGroups as sortConsumption,
} from './spools/charges';
export { everySpool, findSpools } from './spools/inventory';
export const renderSpoolUsage = (props: Parameters<typeof SpoolUsage>[0]) =>
  renderToStaticMarkup(<SpoolUsage {...props} />);
import { Select, type SelectProps } from './components/Select';
import { PersonSelect } from './components/PersonSelect';
export { sections, step, typeAhead } from './components/Select';
export const renderSelect = (props: SelectProps<string>) => renderToStaticMarkup(<Select {...props} />);
export const renderSelectField = (props: SelectProps<string>, error?: string) =>
  renderToStaticMarkup(
    <Field label="Paid to" error={error}>
      <Select {...props} />
    </Field>
  );
export const renderPersonSelects = (people: { id: string; username: string }[], defaultValue?: string) => {
  const options = people.map((p) => (
    <option data-person-name={p.username} data-person-id={p.id} value={p.id} key={p.id}>
      {p.username}
    </option>
  ));
  return {
    people: renderToStaticMarkup(<PersonSelect name="who" people={people} defaultValue={defaultValue} />),
    options: renderToStaticMarkup(
      <PersonSelect name="who" required defaultValue={defaultValue}>
        {options}
      </PersonSelect>
    ),
    placeholder: renderToStaticMarkup(
      <PersonSelect name="who" required defaultValue="">
        <option value="" disabled>
          Someone
        </option>
        {options}
      </PersonSelect>
    ),
  };
};

export function renderFilamentWeight(remainingGrams: number | null, percent: number | null) {
  return renderToStaticMarkup(
    <FilamentPanel
      printer={{ id: 'sim', name: 'Simulator', status: 'idle', online: true }}
      spools={[
        {
          id: 'r',
          printerId: 'sim',
          slot: 0,
          remainingGrams,
          percent,
          capacityGrams: 1000,
          usedGrams: 0,
          liveGrams: 0,
          baseAt: 0,
          spoolmanId: 2,
          spoolmanUpdatedAt: 1,
        },
      ]}
      readOnly
      refresh={() => {}}
    />
  );
}

export function renderSpoolWeightOptions() {
  return renderToStaticMarkup(
    <SpoolSelect
      value="2"
      options={[{ value: '2', name: 'PLA', remaining: 216.10000000000002 }]}
      change={() => {}}
      label="Spool"
    />
  );
}

export function renderRollAdjustment() {
  return renderToStaticMarkup(
    <RollDialog
      request={{
        mode: 'adjust',
        state: { id: 'sim', name: 'Simulator', online: true, status: 'idle' },
        slot: { index: 0, ready: true, single: true },
        roll: {
          id: 'r',
          printerId: 'sim',
          slot: 0,
          remainingGrams: 216.10000000000002,
          capacityGrams: 1000,
          usedGrams: 0,
          liveGrams: 0,
          baseAt: 0,
        },
      }}
      close={() => {}}
    />
  );
}

export { browseLibrary, browsePrinter, crumbsOf, libraryFolders, sorted } from './printing/browse';

import { RowActions, type RowActionsProps } from './components/RowActions';
import { Field, type FieldProps } from './components/Field';
export { compareValues, nextSort } from './components/SortHeader';
export { checkFields } from './components/Field';
export const renderRowActions = (props: RowActionsProps) => renderToStaticMarkup(<RowActions {...props} />);
export const renderField = (props: Omit<FieldProps, 'children'>) =>
  renderToStaticMarkup(
    <Field {...props}>
      <input name="sample" />
    </Field>
  );

export { shortTime } from './components/PrintFacts';

import { CommentList, type CommentThread } from './components/Comments';
export { linkOf } from './spools/SpoolDetails';
export const renderComments = (thread: CommentThread) =>
  renderToStaticMarkup(<CommentList thread={thread} kind="file" />);

import { getSchema } from '@tiptap/core';
import { extensions, fromMarkdown, toMarkdown } from './richtext/editor';
import { Markdown } from './richtext/Markdown';
const richSchema = getSchema(extensions);
// Opened in the editor and saved again.
export const reopen = (text: string) => toMarkdown(fromMarkdown(richSchema, text));
// Typed letter by letter, a paragraph per item and "\n" as a line break.
export const typed = (paragraphs: string[]) =>
  toMarkdown(
    richSchema.node(
      'doc',
      null,
      paragraphs.map((text) =>
        richSchema.node(
          'paragraph',
          null,
          text
            .split('\n')
            .flatMap((line, i) => [
              ...(i ? [richSchema.node('hardBreak')] : []),
              ...(line ? [richSchema.text(line)] : []),
            ])
        )
      )
    )
  );
export const renderMarkdown = (text: string) => renderToStaticMarkup(<Markdown text={text} />);
export { projectPlaces } from './library/ProjectChoice';
export { visiblePlaces } from './library/ProjectExplorer';
export { testChange } from './library/BulkActions';
export { destinationOf, moveNotes, removalOf, topmost } from './library/BulkFolders';
export { commonName, earlierVersion, joinProblem, plainName } from './library/similar';
export { logged, currentAlerts } from './StatusLog';

export function renderFailureAlert(watch: Watch) {
  return renderToStaticMarkup(<FailureAlert printer={{ id: 'sim', status: 'paused', watch }} />);
}
export function renderWatchBadge(watch?: Watch) {
  return renderToStaticMarkup(<WatchBadge watch={watch} />);
}
