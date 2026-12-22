import app from 'flarum/admin/app';
import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import Button from 'flarum/common/components/Button';
import Form from 'flarum/common/components/Form';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import Switch from 'flarum/common/components/Switch';
import extractText from 'flarum/common/utils/extractText';
import type Mithril from 'mithril';
import SupportDepartment from '../../common/models/SupportDepartment';
import TicketCategory from '../../common/models/TicketCategory';
import TicketFormField from '../../common/models/TicketFormField';
import { fieldName, slugify } from '../../common/utils/slug';
import DepartmentMembersModal from './DepartmentMembersModal';

// Kept exported for backwards compatibility with the forum bundle.
export { slugify };

interface CategoryDraft {
  name: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  departmentId: string;
  isActive: boolean;
}

const emptyDraft = (): CategoryDraft => ({
  name: '',
  slug: '',
  slugTouched: false,
  description: '',
  departmentId: '',
  isActive: true,
});

interface DepartmentDraft {
  name: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  isActive: boolean;
}

const emptyDepartmentDraft = (): DepartmentDraft => ({
  name: '',
  slug: '',
  slugTouched: false,
  description: '',
  isActive: true,
});

/** Field types the administrator can add to the ticket form. */
const FIELD_TYPES = ['text', 'textarea', 'number', 'email', 'url', 'date', 'select', 'radio', 'checkbox'];

/** Types that need a list of choices. */
const CHOICE_TYPES = ['select', 'radio', 'checkbox'];

interface FieldDraft {
  label: string;
  name: string;
  nameTouched: boolean;
  type: string;
  /** One choice per line, as typed by the administrator. */
  optionsText: string;
  isRequired: boolean;
  isActive: boolean;
  categoryId: string;
  position: number;
}

const emptyFieldDraft = (): FieldDraft => ({
  label: '',
  name: '',
  nameTouched: false,
  type: 'text',
  optionsText: '',
  isRequired: false,
  isActive: true,
  categoryId: '',
  position: 1,
});

export default class SettingsPage extends ExtensionPage {
  categories: TicketCategory[] = [];
  loadingCategories = true;
  categoriesError = false;

  /** Departments group the support team and route categories to them. */
  departments: SupportDepartment[] = [];
  loadingDepartments = true;
  departmentsError = false;
  showDepartmentForm = false;
  creatingDepartment = false;
  departmentDraft: DepartmentDraft = emptyDepartmentDraft();
  busyDepartmentId: string | null = null;

  showForm = false;
  creating = false;
  draft: CategoryDraft = emptyDraft();

  /** Admin-defined extra fields users fill in when opening a ticket. */
  formFields: TicketFormField[] = [];
  loadingFields = true;
  fieldsError = false;
  showFieldForm = false;
  creatingField = false;
  fieldDraft: FieldDraft = emptyFieldDraft();
  /** The field being edited, or null when the form creates a new one. */
  editingFieldId: string | null = null;

  /** Id of the category currently being saved/deleted, used for per-row spinners. */
  busyCategoryId: string | null = null;

  /** Id of the form field currently being saved/deleted. */
  busyFieldId: string | null = null;

  /** True while the webhook test request is in flight. */
  testingWebhook = false;

  oninit(vnode: any) {
    super.oninit(vnode);
    this.loadDepartments();
    this.loadCategories();
    this.loadFormFields();
  }

  async loadDepartments() {
    this.loadingDepartments = true;
    this.departmentsError = false;
    m.redraw();

    try {
      const result = await app.store.find('support-departments');
      const list = Array.isArray(result) ? result : [];

      this.departments = (list.filter(Boolean) as SupportDepartment[]).sort((a, b) =>
        String(a.name()).localeCompare(String(b.name()))
      );
    } catch (e) {
      this.departments = [];
      this.departmentsError = true;
    } finally {
      this.loadingDepartments = false;
      m.redraw();
    }
  }

  async loadFormFields() {
    this.loadingFields = true;
    this.fieldsError = false;
    m.redraw();

    try {
      const result = await app.store.find('ticket-form-fields', { sort: 'position', include: 'category' });
      const list = Array.isArray(result) ? result : [];

      // A null entry means the store did not know this resource type. Treat
      // that as a load failure instead of silently showing an empty list.
      if (list.some((item) => !item)) {
        throw new Error('ticket-form-fields could not be deserialized');
      }

      this.formFields = list as TicketFormField[];
      this.formFields.sort(
        (a, b) => (Number(a.attribute('position')) || 0) - (Number(b.attribute('position')) || 0)
      );
    } catch (e) {
      this.formFields = [];
      this.fieldsError = true;
    } finally {
      this.loadingFields = false;
      m.redraw();
    }
  }

  async loadCategories() {
    this.loadingCategories = true;
    this.categoriesError = false;
    m.redraw();

    try {
      const result = await app.store.find('ticket-categories');
      const list = Array.isArray(result) ? result : [];

      // Guard against unregistered/invalid payloads: every entry must be a model.
      this.categories = list.filter(Boolean) as TicketCategory[];
      this.categories.sort(
        (a, b) => (Number(a.attribute('position')) || 0) - (Number(b.attribute('position')) || 0)
      );
    } catch (e) {
      this.categories = [];
      this.categoriesError = true;
    } finally {
      this.loadingCategories = false;
      m.redraw();
    }
  }

  /**
   * The settings we manage ourselves (they are not registered in the admin
   * registry), so submit/reset buttons know about them.
   */
  protected settingsEntries() {
    return [
      {
        key: 'cengizkemec-support.auto_close_days',
        label: app.translator.trans('cengizkemec-support.admin.auto_close_days'),
      },
      {
        key: 'cengizkemec-support.email_notifications',
        label: app.translator.trans('cengizkemec-support.admin.email_notifications'),
      },
      {
        key: 'cengizkemec-support.staff_group_id',
        label: app.translator.trans('cengizkemec-support.admin.staff_group'),
      },
      {
        key: 'cengizkemec-support.auto_assign',
        label: app.translator.trans('cengizkemec-support.admin.auto_assign'),
      },
      {
        key: 'cengizkemec-support.webhook_enabled',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.enabled'),
      },
      {
        key: 'cengizkemec-support.webhook_urls',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.urls'),
      },
      {
        key: 'cengizkemec-support.webhook_format',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.format'),
      },
      {
        key: 'cengizkemec-support.webhook_new_ticket',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.new_ticket'),
      },
      {
        key: 'cengizkemec-support.webhook_ticket_reply',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.ticket_reply'),
      },
      {
        key: 'cengizkemec-support.webhook_include_content',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.include_content'),
      },
      {
        key: 'cengizkemec-support.webhook_username',
        label: app.translator.trans('cengizkemec-support.admin.webhooks.username'),
      },
    ];
  }

  /**
   * The support team is a real Flarum group, so the administrator can simply
   * point at the group they already created (e.g. "Destek Ekibi") instead of
   * granting permissions member by member.
   */
  protected groupOptions(): Record<string, string> {
    const options: Record<string, string> = {
      '': app.translator.trans('cengizkemec-support.admin.staff_group_none') as string,
    };

    const groups = (app.store.all('groups') as any[]) || [];

    groups
      .slice()
      .sort((a: any, b: any) => String(a.nameSingular()).localeCompare(String(b.nameSingular())))
      .forEach((group: any) => {
        const id = String(group.id());

        // Guests can never own a ticket; showing the group would only invite a
        // misconfiguration.
        if (id === '2') return;

        options[id] = group.nameSingular();
      });

    return options;
  }

  /**
   * Options for the "department" selects. The empty value means "no
   * department": the category keeps using the general support team.
   */
  protected departmentOptions(): Record<string, string> {
    const options: Record<string, string> = {
      '': app.translator.trans('cengizkemec-support.admin.categories.department_none') as string,
    };

    this.departments.forEach((department) => {
      options[String(department.id())] = department.isActive()
        ? department.name()
        : extractText(app.translator.trans('cengizkemec-support.admin.departments.option_inactive', { name: department.name() }) as any);
    });

    return options;
  }

  content() {
    return (
      <div className="ExtensionPage-settings">
        <div className="container">{this.settingsSection()}</div>
        <div className="container SupportAdmin">
          <hr className="SupportAdmin-divider" />
          {this.formsSection()}
          <hr className="SupportAdmin-divider" />
          {this.departmentsSection()}
          <hr className="SupportAdmin-divider" />
          {this.categoriesSection()}
        </div>
      </div>
    );
  }

  protected settingsSection() {
    return (
      <Form>
        <h3 className="ExtensionPage-subHeader">
          {app.translator.trans('cengizkemec-support.admin.settings')}
        </h3>

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.auto_close_days',
          type: 'number',
          label: app.translator.trans('cengizkemec-support.admin.auto_close_days'),
          help: app.translator.trans('cengizkemec-support.admin.auto_close_days_help'),
          min: 1,
          max: 365,
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.email_notifications',
          type: 'boolean',
          label: app.translator.trans('cengizkemec-support.admin.email_notifications'),
          help: app.translator.trans('cengizkemec-support.admin.email_notifications_help'),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.staff_group_id',
          type: 'select',
          label: app.translator.trans('cengizkemec-support.admin.staff_group'),
          help: app.translator.trans('cengizkemec-support.admin.staff_group_help'),
          options: this.groupOptions(),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.auto_assign',
          type: 'boolean',
          label: app.translator.trans('cengizkemec-support.admin.auto_assign'),
          help: app.translator.trans('cengizkemec-support.admin.auto_assign_help'),
        })}

        <h3 className="ExtensionPage-subHeader">
          {app.translator.trans('cengizkemec-support.admin.webhooks.title')}
        </h3>
        <p className="helpText">{app.translator.trans('cengizkemec-support.admin.webhooks.help')}</p>

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_enabled',
          type: 'boolean',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.enabled'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.enabled_help'),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_urls',
          type: 'textarea',
          rows: 4,
          placeholder: 'https://discord.com/api/webhooks/...',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.urls'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.urls_help'),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_format',
          type: 'select',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.format'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.format_help'),
          options: {
            discord: app.translator.trans('cengizkemec-support.admin.webhooks.format_discord'),
            slack: app.translator.trans('cengizkemec-support.admin.webhooks.format_slack'),
            teams: app.translator.trans('cengizkemec-support.admin.webhooks.format_teams'),
            generic: app.translator.trans('cengizkemec-support.admin.webhooks.format_generic'),
          },
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_new_ticket',
          type: 'boolean',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.new_ticket'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.new_ticket_help'),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_ticket_reply',
          type: 'boolean',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.ticket_reply'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.ticket_reply_help'),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_include_content',
          type: 'boolean',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.include_content'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.include_content_help'),
        })}

        {this.buildSettingComponent({
          setting: 'cengizkemec-support.webhook_username',
          type: 'text',
          label: app.translator.trans('cengizkemec-support.admin.webhooks.username'),
          help: app.translator.trans('cengizkemec-support.admin.webhooks.username_help'),
        })}

        <div className="Form-group">
          <Button
            className="Button"
            icon="fas fa-paper-plane"
            loading={this.testingWebhook}
            disabled={this.testingWebhook}
            onclick={() => this.testWebhook()}
          >
            {app.translator.trans('cengizkemec-support.admin.webhooks.test')}
          </Button>
          <p className="helpText">{app.translator.trans('cengizkemec-support.admin.webhooks.test_help')}</p>
        </div>

        <div className="Form-group Form-controls">
          {this.submitButton()}
          {this.resetButton(
            this.settingsEntries(),
            app.translator.trans(
              'core.admin.extension.reset_settings.title_extension',
              { extensionTitle: this.extension.extra['flarum-extension'].title },
              true
            ),
            this.extension.id
          )}
        </div>
      </Form>
    );
  }

  /**
   * HESK-style ticket form builder: the administrator decides which extra
   * questions a user answers when they open a ticket.
   */
  protected formsSection() {
    return (
      <div className="SupportAdmin-section">
        <div className="SupportAdmin-header">
          <div className="SupportAdmin-headerText">
            <h3 className="ExtensionPage-subHeader">
              {app.translator.trans('cengizkemec-support.admin.forms.title')}
            </h3>
            <p className="helpText">{app.translator.trans('cengizkemec-support.admin.forms.help')}</p>
          </div>

          <Button
            className="Button Button--primary"
            icon={this.showFieldForm ? 'fas fa-times' : 'fas fa-plus'}
            disabled={this.loadingFields}
            onclick={() => {
              if (this.showFieldForm) {
                this.closeFieldForm();
              } else {
                this.openCreateFieldForm();
              }
            }}
          >
            {this.showFieldForm
              ? app.translator.trans('cengizkemec-support.admin.forms.cancel')
              : app.translator.trans('cengizkemec-support.admin.forms.add')}
          </Button>
        </div>

        {this.showFieldForm && this.fieldForm()}

        {this.fieldsBody()}
      </div>
    );
  }

  protected fieldForm() {
    const draft = this.fieldDraft;
    const editing = this.editingFieldId !== null;
    const needsOptions = CHOICE_TYPES.indexOf(draft.type) >= 0;
    const options = this.parseOptions(draft.optionsText);
    const effectiveName = editing
      ? draft.name.trim() || fieldName(draft.label)
      : fieldName(draft.name || draft.label);
    const nameConflict = this.formFields.some(
      (field) => String(field.id()) !== String(this.editingFieldId) && String(field.name() || '') === effectiveName
    );

    const valid =
      !!draft.label.trim() &&
      !!effectiveName &&
      !nameConflict &&
      (!needsOptions || options.length > 0);

    return (
      <div className="Form SupportAdmin-form">
        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.forms.field_label')}</label>
          <input
            className="FormControl"
            value={draft.label}
            oninput={(event: Event) => {
              draft.label = (event.target as HTMLInputElement).value;
              if (!draft.nameTouched) draft.name = fieldName(draft.label);
            }}
          />
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.forms.field_label_help')}
          </p>
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.forms.field_name')}</label>
          <input
            className="FormControl"
            value={draft.name}
            oninput={(event: Event) => {
              draft.name = (event.target as HTMLInputElement).value;
              draft.nameTouched = true;
            }}
          />
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.forms.field_name_help', {
              name: effectiveName || '-',
            })}
          </p>
          {nameConflict && (
            <p className="helpText SupportAdmin-errorText">
              {app.translator.trans('cengizkemec-support.admin.forms.name_taken')}
            </p>
          )}
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.forms.field_type')}</label>
          <select
            className="FormControl"
            value={draft.type}
            onchange={(event: Event) => {
              draft.type = (event.target as HTMLSelectElement).value;
            }}
          >
            {FIELD_TYPES.map((type) => (
              <option value={type}>
                {app.translator.trans('cengizkemec-support.admin.forms.type.' + type)}
              </option>
            ))}
          </select>
        </div>

        {needsOptions && (
          <div className="Form-group">
            <label>{app.translator.trans('cengizkemec-support.admin.forms.field_options')}</label>
            <textarea
              className="FormControl"
              rows={4}
              value={draft.optionsText}
              oninput={(event: Event) => {
                draft.optionsText = (event.target as HTMLTextAreaElement).value;
              }}
            />
            <p className="helpText">
              {app.translator.trans('cengizkemec-support.admin.forms.field_options_help')}
            </p>
          </div>
        )}

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.forms.field_category')}</label>
          <select
            className="FormControl"
            value={draft.categoryId}
            onchange={(event: Event) => {
              draft.categoryId = (event.target as HTMLSelectElement).value;
            }}
          >
            <option value="">{app.translator.trans('cengizkemec-support.admin.forms.category_all')}</option>
            {this.categories.map((category) => (
              <option value={String(category.id())}>{category.name()}</option>
            ))}
          </select>
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.forms.field_category_help')}
          </p>
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.forms.position')}</label>
          <input
            className="FormControl"
            type="number"
            min={0}
            step={1}
            value={draft.position}
            oninput={(event: Event) => {
              const value = parseInt((event.target as HTMLInputElement).value, 10);
              draft.position = Number.isFinite(value) && value >= 0 ? value : 0;
            }}
          />
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.forms.position_help')}
          </p>
        </div>

        <div className="Form-group">
          <Switch state={draft.isRequired} onchange={(value: boolean) => (draft.isRequired = value)}>
            {app.translator.trans('cengizkemec-support.admin.forms.field_required')}
          </Switch>
        </div>

        <div className="Form-group">
          <Switch state={draft.isActive} onchange={(value: boolean) => (draft.isActive = value)}>
            {app.translator.trans('cengizkemec-support.admin.forms.field_active')}
          </Switch>
        </div>

        <div className="Form-group Form-controls">
          <Button
            className="Button Button--primary"
            icon={editing ? 'fas fa-save' : 'fas fa-plus'}
            loading={this.creatingField}
            disabled={this.creatingField || !valid}
            onclick={() => this.saveField()}
          >
            {editing
              ? app.translator.trans('cengizkemec-support.admin.forms.save')
              : app.translator.trans('cengizkemec-support.admin.forms.create')}
          </Button>

          <Button
            className="Button"
            disabled={this.creatingField}
            onclick={() => this.closeFieldForm()}
          >
            {app.translator.trans('cengizkemec-support.admin.forms.cancel')}
          </Button>
        </div>
      </div>
    );
  }

  protected fieldsBody() {
    if (this.loadingFields) {
      return (
        <div className="SupportAdmin-state">
          <LoadingIndicator />
        </div>
      );
    }

    if (this.fieldsError) {
      return (
        <div className="SupportAdmin-state">
          <div className="Alert Alert--warning">
            <span className="Alert-body">
              {app.translator.trans('cengizkemec-support.admin.forms.load_error')}
            </span>
          </div>
        </div>
      );
    }

    if (!this.formFields.length) {
      return (
        <div className="SupportAdmin-state">
          <p className="helpText">{app.translator.trans('cengizkemec-support.admin.forms.empty')}</p>
        </div>
      );
    }

    return (
      <table className="SupportAdmin-table">
        <thead>
          <tr>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.field_label')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.field_name')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.field_type')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.field_category')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.position')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.field_required')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.forms.field_active')}</th>
            <th className="SupportAdmin-actionsColumn" />
          </tr>
        </thead>
        <tbody>{this.formFields.map((field) => this.renderFieldRow(field))}</tbody>
      </table>
    );
  }

  protected renderFieldRow(field: TicketFormField) {
    const id = String(field.id());
    const busy = this.busyFieldId === id;
    const category = field.category();

    return (
      <tr key={id}>
        <td>
          <strong>{field.label()}</strong>
        </td>
        <td>
          <code>{field.name()}</code>
        </td>
        <td>{app.translator.trans('cengizkemec-support.admin.forms.type.' + field.type())}</td>
        <td className="SupportAdmin-description">{category ? category.name() : app.translator.trans('cengizkemec-support.admin.forms.category_all')}</td>
        <td className="SupportAdmin-position">{Number(field.attribute('position')) || 0}</td>
        <td className="SupportAdmin-position">{field.isRequired() ? '✓' : '—'}</td>
        <td>
          <Switch state={!!field.isActive()} loading={busy} onchange={() => this.toggleFieldActive(field)} />
        </td>
        <td className="SupportAdmin-actionsColumn">
          <Button
            className="Button Button--small"
            icon="fas fa-pen"
            disabled={busy}
            onclick={() => this.editField(field)}
          >
            {app.translator.trans('cengizkemec-support.admin.forms.edit')}
          </Button>{' '}
          <Button
            className="Button Button--danger Button--small"
            icon="fas fa-trash-alt"
            loading={busy}
            disabled={busy}
            onclick={() => this.deleteField(field)}
          >
            {app.translator.trans('cengizkemec-support.admin.forms.delete')}
          </Button>
        </td>
      </tr>
    );
  }

  /** Turn the textarea content into a clean list of choices. */
  protected parseOptions(text: string): string[] {
    return (text || '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  }

  protected nextFieldPosition(): number {
    return (
      this.formFields.reduce(
        (max, field) => Math.max(max, Number(field.attribute('position')) || 0),
        0
      ) + 1
    );
  }

  protected openCreateFieldForm() {
    this.editingFieldId = null;
    this.fieldDraft = emptyFieldDraft();
    this.fieldDraft.position = this.nextFieldPosition();
    this.showFieldForm = true;
    m.redraw();
  }

  protected closeFieldForm() {
    this.showFieldForm = false;
    this.editingFieldId = null;
    this.fieldDraft = emptyFieldDraft();
    m.redraw();
  }

  protected editField(field: TicketFormField) {
    const category = field.category();

    this.editingFieldId = String(field.id());
    this.fieldDraft = {
      label: field.label() || '',
      name: field.name() || '',
      nameTouched: true,
      type: field.type() || 'text',
      optionsText: (field.options() || []).join('\n'),
      isRequired: !!field.isRequired(),
      isActive: field.isActive() !== false,
      categoryId: category ? String(category.id()) : '',
      position: Number(field.attribute('position')) || 0,
    };
    this.showFieldForm = true;
    m.redraw();
  }

  async saveField() {
    const label = this.fieldDraft.label.trim();
    const editingId = this.editingFieldId;
    // When editing, send the key unchanged so a legacy mixed-case key is not
    // silently rewritten. The server only normalises a key the admin changed.
    // Clearing the key falls back to a key generated from the label.
    const name = editingId
      ? this.fieldDraft.name.trim() || fieldName(label)
      : fieldName(this.fieldDraft.name || label);
    const needsOptions = CHOICE_TYPES.indexOf(this.fieldDraft.type) >= 0;
    const options = needsOptions ? this.parseOptions(this.fieldDraft.optionsText) : [];

    if (!label || !name) return;
    if (needsOptions && !options.length) return;

    const duplicate = this.formFields.some(
      (field) => String(field.id()) !== String(editingId) && String(field.name() || '') === name
    );

    if (duplicate) {
      app.alerts.show(
        { type: 'error' },
        app.translator.trans('cengizkemec-support.admin.forms.name_taken')
      );
      return;
    }

    this.creatingField = true;
    m.redraw();

    try {
      const attributes: any = {
        label,
        name,
        type: this.fieldDraft.type,
        options,
        isRequired: this.fieldDraft.isRequired,
        isActive: this.fieldDraft.isActive,
        position: this.fieldDraft.position,
      };

      await this.persistField(editingId, attributes);

      this.fieldDraft = emptyFieldDraft();
      this.editingFieldId = null;
      this.showFieldForm = false;

      app.alerts.show(
        { type: 'success' },
        app.translator.trans(
          editingId
            ? 'cengizkemec-support.admin.forms.updated'
            : 'cengizkemec-support.admin.forms.created'
        )
      );

      await this.loadFormFields();
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.forms.save_error');
    } finally {
      this.creatingField = false;
      m.redraw();
    }
  }

  /**
   * Use app.request directly instead of Model.save() because a null category
   * relationship must be sent explicitly when a field is changed back from a
   * category-specific field to a global one (Model.save skips null values).
   */
  protected async persistField(id: string | null, attributes: any) {
    const payload: any = {
      data: {
        type: 'ticket-form-fields',
        attributes,
      },
    };

    if (id) {
      payload.data.id = String(id);
    }

    if (this.fieldDraft.categoryId) {
      payload.data.relationships = {
        category: {
          data: { type: 'ticket-categories', id: String(this.fieldDraft.categoryId) },
        },
      };
    } else if (id) {
      payload.data.relationships = {
        category: { data: null },
      };
    }

    const response = await app.request({
      method: id ? 'PATCH' : 'POST',
      url: app.forum.attribute('apiUrl') + (id ? `/ticket-form-fields/${id}` : '/ticket-form-fields'),
      body: payload,
    });

    app.store.pushPayload(response as any);
  }

  async toggleFieldActive(field: TicketFormField) {
    const id = String(field.id());

    this.busyFieldId = id;
    m.redraw();

    try {
      await field.save({ isActive: !field.isActive() });

      if (this.editingFieldId === id) {
        this.fieldDraft.isActive = !!field.isActive();
      }
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.forms.save_error');
      await this.loadFormFields();
    } finally {
      this.busyFieldId = null;
      m.redraw();
    }
  }

  async deleteField(field: TicketFormField) {
    const id = String(field.id());
    const label = field.label();

    const confirmed = await app.confirm({
      message: app.translator.trans('cengizkemec-support.admin.forms.confirm_delete', { label }),
      danger: true,
    });

    if (!confirmed) return;

    this.busyFieldId = id;
    m.redraw();

    try {
      await field.delete();

      this.formFields = this.formFields.filter((item) => String(item.id()) !== id);

      if (this.editingFieldId === id) {
        this.closeFieldForm();
      }

      app.alerts.show(
        { type: 'success' },
        app.translator.trans('cengizkemec-support.admin.forms.deleted')
      );
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.forms.delete_error');
      await this.loadFormFields();
    } finally {
      this.busyFieldId = null;
      m.redraw();
    }
  }

  /**
   * Departments: the groups of people that answer tickets. Categories point at
   * a department so tickets are routed (assignment + notifications) to its
   * members.
   */
  protected departmentsSection() {
    return (
      <div className="SupportAdmin-section">
        <div className="SupportAdmin-header">
          <div className="SupportAdmin-headerText">
            <h3 className="ExtensionPage-subHeader">
              {app.translator.trans('cengizkemec-support.admin.departments.title')}
            </h3>
            <p className="helpText">{app.translator.trans('cengizkemec-support.admin.departments.help')}</p>
          </div>

          <Button
            className="Button Button--primary"
            icon={this.showDepartmentForm ? 'fas fa-times' : 'fas fa-plus'}
            disabled={this.loadingDepartments}
            onclick={() => {
              this.showDepartmentForm = !this.showDepartmentForm;
              if (this.showDepartmentForm) this.departmentDraft = emptyDepartmentDraft();
              m.redraw();
            }}
          >
            {this.showDepartmentForm
              ? app.translator.trans('cengizkemec-support.admin.departments.cancel')
              : app.translator.trans('cengizkemec-support.admin.departments.add')}
          </Button>
        </div>

        {this.showDepartmentForm && this.departmentForm()}

        {this.departmentsBody()}
      </div>
    );
  }

  protected departmentForm() {
    const draft = this.departmentDraft;
    const valid = !!draft.name.trim() && !!slugify(draft.slug || draft.name).length;

    return (
      <div className="Form SupportAdmin-form">
        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.departments.field_name')}</label>
          <input
            className="FormControl"
            value={draft.name}
            oninput={(event: Event) => {
              draft.name = (event.target as HTMLInputElement).value;
              if (!draft.slugTouched) draft.slug = slugify(draft.name);
            }}
          />
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.departments.field_slug')}</label>
          <input
            className="FormControl"
            value={draft.slug}
            oninput={(event: Event) => {
              draft.slug = (event.target as HTMLInputElement).value;
              draft.slugTouched = true;
            }}
          />
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.departments.field_slug_help', {
              slug: slugify(draft.slug || draft.name) || '-',
            })}
          </p>
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.departments.field_description')}</label>
          <textarea
            className="FormControl"
            rows={2}
            value={draft.description}
            oninput={(event: Event) => {
              draft.description = (event.target as HTMLTextAreaElement).value;
            }}
          />
        </div>

        <div className="Form-group">
          <Switch state={draft.isActive} onchange={(value: boolean) => (draft.isActive = value)}>
            {app.translator.trans('cengizkemec-support.admin.departments.field_active')}
          </Switch>
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.departments.field_active_help')}
          </p>
        </div>

        <div className="Form-group Form-controls">
          <Button
            className="Button Button--primary"
            icon="fas fa-plus"
            loading={this.creatingDepartment}
            disabled={this.creatingDepartment || !valid}
            onclick={() => this.createDepartment()}
          >
            {app.translator.trans('cengizkemec-support.admin.departments.create')}
          </Button>

          <Button
            className="Button"
            disabled={this.creatingDepartment}
            onclick={() => {
              this.showDepartmentForm = false;
              this.departmentDraft = emptyDepartmentDraft();
              m.redraw();
            }}
          >
            {app.translator.trans('cengizkemec-support.admin.departments.cancel')}
          </Button>
        </div>
      </div>
    );
  }

  protected departmentsBody() {
    if (this.loadingDepartments) {
      return (
        <div className="SupportAdmin-state">
          <LoadingIndicator />
        </div>
      );
    }

    if (this.departmentsError) {
      return (
        <div className="SupportAdmin-state">
          <div className="Alert Alert--warning">
            <span className="Alert-body">
              {app.translator.trans('cengizkemec-support.admin.departments.load_error')}
            </span>
          </div>
        </div>
      );
    }

    if (!this.departments.length) {
      return (
        <div className="SupportAdmin-state">
          <p className="helpText">{app.translator.trans('cengizkemec-support.admin.departments.empty')}</p>
        </div>
      );
    }

    return (
      <table className="SupportAdmin-table">
        <thead>
          <tr>
            <th>{app.translator.trans('cengizkemec-support.admin.departments.field_name')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.departments.field_slug')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.departments.field_description')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.departments.members')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.departments.field_active')}</th>
            <th className="SupportAdmin-actionsColumn" />
          </tr>
        </thead>
        <tbody>{this.departments.map((department) => this.renderDepartmentRow(department))}</tbody>
      </table>
    );
  }

  protected renderDepartmentRow(department: SupportDepartment) {
    const id = String(department.id());
    const busy = this.busyDepartmentId === id;
    const memberCount = Number(department.memberCount ? department.memberCount() : 0);

    return (
      <tr key={id}>
        <td>
          <strong>{department.name()}</strong>
        </td>
        <td>
          <code>{department.slug()}</code>
        </td>
        <td className="SupportAdmin-description">{department.description() || '—'}</td>
        <td className="SupportAdmin-position">
          <Button
            className="Button Button--small"
            icon="fas fa-users"
            disabled={busy}
            onclick={() => this.openMembers(department)}
          >
            {memberCount
              ? app.translator.trans('cengizkemec-support.admin.departments.members_count', { count: memberCount })
              : app.translator.trans('cengizkemec-support.admin.departments.members_none')}
          </Button>
        </td>
        <td>
          <Switch state={!!department.isActive()} loading={busy} onchange={() => this.toggleDepartmentActive(department)} />
        </td>
        <td className="SupportAdmin-actionsColumn">
          <Button
            className="Button Button--danger Button--small"
            icon="fas fa-trash-alt"
            loading={busy}
            disabled={busy}
            onclick={() => this.deleteDepartment(department)}
          >
            {app.translator.trans('cengizkemec-support.admin.departments.delete')}
          </Button>
        </td>
      </tr>
    );
  }

  openMembers(department: SupportDepartment) {
    app.modal.show(DepartmentMembersModal, {
      department,
      onsave: () => this.loadDepartments(),
    } as any);
  }

  async createDepartment() {
    const name = this.departmentDraft.name.trim();
    const slug = slugify(this.departmentDraft.slug || name);

    if (!name || !slug) return;

    this.creatingDepartment = true;
    m.redraw();

    try {
      await app.store.createRecord('support-departments').save({
        name,
        slug,
        description: this.departmentDraft.description.trim() || null,
        isActive: this.departmentDraft.isActive,
      });

      this.departmentDraft = emptyDepartmentDraft();
      this.showDepartmentForm = false;

      app.alerts.show(
        { type: 'success' },
        app.translator.trans('cengizkemec-support.admin.departments.created')
      );

      await this.loadDepartments();
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.departments.save_error');
    } finally {
      this.creatingDepartment = false;
      m.redraw();
    }
  }

  async toggleDepartmentActive(department: SupportDepartment) {
    const id = String(department.id());

    this.busyDepartmentId = id;
    m.redraw();

    try {
      await department.save({ isActive: !department.isActive() });
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.departments.save_error');
      await this.loadDepartments();
    } finally {
      this.busyDepartmentId = null;
      m.redraw();
    }
  }

  async deleteDepartment(department: SupportDepartment) {
    const id = String(department.id());
    const name = department.name();

    const confirmed = await app.confirm({
      message: app.translator.trans('cengizkemec-support.admin.departments.confirm_delete', { name }),
      danger: true,
    });

    if (!confirmed) return;

    this.busyDepartmentId = id;
    m.redraw();

    try {
      await department.delete();

      this.departments = this.departments.filter((item) => String(item.id()) !== id);

      // Categories that pointed at this department were unlinked server-side.
      await this.loadCategories();

      app.alerts.show(
        { type: 'success' },
        app.translator.trans('cengizkemec-support.admin.departments.deleted')
      );
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.departments.delete_error');
      await this.loadDepartments();
    } finally {
      this.busyDepartmentId = null;
      m.redraw();
    }
  }

  protected categoriesSection() {
    return (
      <div className="SupportAdmin-section">
        <div className="SupportAdmin-header">
          <div className="SupportAdmin-headerText">
            <h3 className="ExtensionPage-subHeader">
              {app.translator.trans('cengizkemec-support.admin.categories.title')}
            </h3>
            <p className="helpText">{app.translator.trans('cengizkemec-support.admin.categories.help')}</p>
          </div>

          <Button
            className="Button Button--primary"
            icon={this.showForm ? 'fas fa-times' : 'fas fa-plus'}
            disabled={this.loadingCategories}
            onclick={() => {
              this.showForm = !this.showForm;
              if (this.showForm) this.draft = emptyDraft();
              m.redraw();
            }}
          >
            {this.showForm
              ? app.translator.trans('cengizkemec-support.admin.categories.cancel')
              : app.translator.trans('cengizkemec-support.admin.categories.add')}
          </Button>
        </div>

        {this.showForm && this.categoryForm()}

        {this.categoriesBody()}
      </div>
    );
  }

  protected categoryForm() {
    const draft = this.draft;
    const valid = !!draft.name.trim() && !!slugify(draft.slug || draft.name).length;

    return (
      <div className="Form SupportAdmin-form">
        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.categories.field_name')}</label>
          <input
            className="FormControl"
            value={draft.name}
            oninput={(event: Event) => {
              draft.name = (event.target as HTMLInputElement).value;
              if (!draft.slugTouched) draft.slug = slugify(draft.name);
            }}
          />
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.categories.field_slug')}</label>
          <input
            className="FormControl"
            value={draft.slug}
            oninput={(event: Event) => {
              draft.slug = (event.target as HTMLInputElement).value;
              draft.slugTouched = true;
            }}
          />
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.categories.field_slug_help', {
              slug: slugify(draft.slug || draft.name) || '-',
            })}
          </p>
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.categories.field_description')}</label>
          <textarea
            className="FormControl"
            rows={2}
            value={draft.description}
            oninput={(event: Event) => {
              draft.description = (event.target as HTMLTextAreaElement).value;
            }}
          />
        </div>

        <div className="Form-group">
          <label>{app.translator.trans('cengizkemec-support.admin.categories.field_department')}</label>
          <select
            className="FormControl"
            value={draft.departmentId}
            onchange={(event: Event) => {
              draft.departmentId = (event.target as HTMLSelectElement).value;
            }}
          >
            {Object.entries(this.departmentOptions()).map(([value, label]) => (
              <option value={value}>{label}</option>
            ))}
          </select>
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.categories.field_department_help')}
          </p>
        </div>

        <div className="Form-group">
          <Switch state={draft.isActive} onchange={(value: boolean) => (draft.isActive = value)}>
            {app.translator.trans('cengizkemec-support.admin.categories.field_active')}
          </Switch>
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.categories.field_active_help')}
          </p>
        </div>

        <div className="Form-group Form-controls">
          <Button
            className="Button Button--primary"
            icon="fas fa-plus"
            loading={this.creating}
            disabled={this.creating || !valid}
            onclick={() => this.createCategory()}
          >
            {app.translator.trans('cengizkemec-support.admin.categories.create')}
          </Button>

          <Button
            className="Button"
            disabled={this.creating}
            onclick={() => {
              this.showForm = false;
              this.draft = emptyDraft();
              m.redraw();
            }}
          >
            {app.translator.trans('cengizkemec-support.admin.categories.cancel')}
          </Button>
        </div>
      </div>
    );
  }

  protected categoriesBody() {
    if (this.loadingCategories) {
      return (
        <div className="SupportAdmin-state">
          <LoadingIndicator />
        </div>
      );
    }

    if (this.categoriesError) {
      return (
        <div className="SupportAdmin-state">
          <div className="Alert Alert--warning">
            <span className="Alert-body">
              {app.translator.trans('cengizkemec-support.admin.categories.load_error')}
            </span>
          </div>
        </div>
      );
    }

    if (!this.categories.length) {
      return (
        <div className="SupportAdmin-state">
          <p className="helpText">
            {app.translator.trans('cengizkemec-support.admin.categories.empty')}
          </p>
        </div>
      );
    }

    return (
      <table className="SupportAdmin-table">
        <thead>
          <tr>
            <th>{app.translator.trans('cengizkemec-support.admin.categories.field_name')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.categories.field_slug')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.categories.field_description')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.categories.field_department')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.categories.position')}</th>
            <th>{app.translator.trans('cengizkemec-support.admin.categories.field_active')}</th>
            <th className="SupportAdmin-actionsColumn" />
          </tr>
        </thead>
        <tbody>{this.categories.map((category) => this.renderCategoryRow(category))}</tbody>
      </table>
    );
  }

  protected renderCategoryRow(category: TicketCategory) {
    const id = String(category.id());
    const busy = this.busyCategoryId === id;

    return (
      <tr key={id}>
        <td>
          <strong>{category.name()}</strong>
        </td>
        <td>
          <code>{category.slug()}</code>
        </td>
        <td className="SupportAdmin-description">{category.description() || '—'}</td>
        <td>
          <select
            className="FormControl"
            value={category.departmentId() ? String(category.departmentId()) : ''}
            disabled={busy}
            onchange={(event: Event) => this.assignDepartment(category, (event.target as HTMLSelectElement).value)}
          >
            {Object.entries(this.departmentOptions()).map(([value, label]) => (
              <option value={value}>{label}</option>
            ))}
          </select>
        </td>
        <td className="SupportAdmin-position">
          <input className="FormControl" style={{width:'62px'}} type="number" value={Number(category.attribute('position')) || 0} onChange={(e: Event) => {
            const pos = Number((e.target as HTMLInputElement).value) || 0;
            this.busyCategoryId = String(category.id());
            m.redraw();
            category.save({position: pos}).finally(() => { this.busyCategoryId = null; this.loadCategories(); });
          }} />
        </td>
        <td>
          <Switch state={!!category.isActive()} loading={busy} onchange={() => this.toggleActive(category)} />
        </td>
        <td className="SupportAdmin-actionsColumn">
          <Button
            className="Button Button--danger Button--small"
            icon="fas fa-trash-alt"
            loading={busy}
            disabled={busy}
            onclick={() => this.deleteCategory(category)}
          >
            {app.translator.trans('cengizkemec-support.admin.categories.delete')}
          </Button>
        </td>
      </tr>
    );
  }

  async createCategory() {
    const name = this.draft.name.trim();
    const slug = slugify(this.draft.slug || name);

    if (!name || !slug) return;

    this.creating = true;
    m.redraw();

    try {
      await app.store.createRecord('ticket-categories').save({
        name,
        slug,
        description: this.draft.description.trim() || null,
        departmentId: this.draft.departmentId ? Number(this.draft.departmentId) : null,
        position: this.nextPosition(),
        isActive: this.draft.isActive,
      });

      this.draft = emptyDraft();
      this.showForm = false;

      app.alerts.show(
        { type: 'success' },
        app.translator.trans('cengizkemec-support.admin.categories.created')
      );

      await this.loadCategories();
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.categories.save_error');
    } finally {
      this.creating = false;
      m.redraw();
    }
  }

  async toggleActive(category: TicketCategory) {
    const id = String(category.id());

    this.busyCategoryId = id;
    m.redraw();

    try {
      await category.save({ isActive: !category.isActive() });
    } catch (e) {
      // Roll back to the server state so the switch never lies about the value.
      this.showError(e, 'cengizkemec-support.admin.categories.save_error');
      await this.loadCategories();
    } finally {
      this.busyCategoryId = null;
      m.redraw();
    }
  }

  /**
   * Point a category at a department (or unlink it) straight from the table
   * row; the select saves on change.
   */
  async assignDepartment(category: TicketCategory, value: string) {
    const id = String(category.id());

    this.busyCategoryId = id;
    m.redraw();

    try {
      await category.save({ departmentId: value ? Number(value) : null });
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.categories.save_error');
      await this.loadCategories();
    } finally {
      this.busyCategoryId = null;
      m.redraw();
    }
  }

  async deleteCategory(category: TicketCategory) {
    const id = String(category.id());
    const name = category.name();

    const confirmed = await app.confirm({
      message: app.translator.trans('cengizkemec-support.admin.categories.confirm_delete', { name }),
      danger: true,
    });

    if (!confirmed) return;

    this.busyCategoryId = id;
    m.redraw();

    try {
      await category.delete();

      this.categories = this.categories.filter((item) => String(item.id()) !== id);

      app.alerts.show(
        { type: 'success' },
        app.translator.trans('cengizkemec-support.admin.categories.deleted')
      );
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.categories.delete_error');
      await this.loadCategories();
    } finally {
      this.busyCategoryId = null;
      m.redraw();
    }
  }

  /** Next free position, so newly created categories are appended in order. */
  protected nextPosition(): number {
    return this.categories.reduce(
      (max, category) => Math.max(max, Number(category.attribute('position')) || 0),
      0
    ) + 1;
  }

  /**
   * Send a test message to the URLs currently typed into the form, before the
   * settings are saved.
   */
  async testWebhook() {
    if (this.testingWebhook) return;

    this.testingWebhook = true;
    m.redraw();

    try {
      const response: any = await app.request({
        method: 'POST',
        url: app.forum.attribute('apiUrl') + '/support/webhook/test',
        body: {
          urls: String(this.setting('cengizkemec-support.webhook_urls')() ?? ''),
          format: String(this.setting('cengizkemec-support.webhook_format')() ?? 'discord'),
        },
      });

      const results = Array.isArray(response?.results) ? response.results : [];

      if (!results.length) {
        app.alerts.show(
          { type: 'error' },
          app.translator.trans('cengizkemec-support.admin.webhooks.test_no_urls')
        );
        return;
      }

      const failed = results.filter((result: any) => !result.ok);

      if (!failed.length) {
        app.alerts.show(
          { type: 'success' },
          app.translator.trans('cengizkemec-support.admin.webhooks.test_success', {
            count: results.length,
          })
        );
        return;
      }

      const detail = failed
        .map((result: any) => {
          const status = result.status ? `${result.status} ` : '';
          return `${result.endpoint}: ${status}${result.error || ''}`.trim();
        })
        .join(' · ');

      app.alerts.show(
        { type: 'error' },
        extractText(
          app.translator.trans('cengizkemec-support.admin.webhooks.test_failure', {
            count: failed.length,
          })
        ) + ` ${detail}`
      );
    } catch (e) {
      this.showError(e, 'cengizkemec-support.admin.webhooks.test_failure_generic');
    } finally {
      this.testingWebhook = false;
      m.redraw();
    }
  }

  protected showError(error: any, fallbackKey: string) {
    const errors = error?.response?.errors;
    const detail = Array.isArray(errors)
      ? errors
          .map((item: any) => item?.detail)
          .filter(Boolean)
          .join(' ')
      : null;

    app.alerts.show(
      { type: 'error' },
      detail || app.translator.trans(fallbackKey)
    );
  }
}
