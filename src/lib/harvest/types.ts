// The parts of Harvest API v2 records that the importer reads.
type Ref = { id: number; name?: string };

export type Company = { name?: string; week_start_day?: string; time_format?: string };
export type Client = { id: number; name: string; is_active: boolean; address: string | null; currency: string | null };
export type Contact = { id: number; client: Ref; first_name: string | null; last_name: string | null; email: string | null; phone_office: string | null; phone_mobile: string | null; title: string | null };
export type User = {
  id: number; first_name: string; last_name: string; email: string; timezone: string | null; is_contractor: boolean; is_active: boolean;
  weekly_capacity: number | null; default_hourly_rate: number | null; cost_rate: number | null; access_roles?: string[];
};
export type Task = { id: number; name: string; billable_by_default: boolean; default_hourly_rate: number | null; is_default: boolean; is_active: boolean };
export type Project = {
  id: number; client: Ref | null; name: string; code: string | null; is_active: boolean; is_billable: boolean; is_fixed_fee: boolean;
  bill_by: string; hourly_rate: number | null; budget: number | null; budget_by: string; budget_is_monthly: boolean;
  notify_when_over_budget: boolean; over_budget_notification_percentage: number | null; show_budget_to_all: boolean;
  cost_budget: number | null; fee: number | null; notes: string | null; starts_on: string | null; ends_on: string | null;
};
export type TaskAssignment = { id: number; project: Ref; task: Ref; is_active: boolean; billable: boolean; hourly_rate: number | null; budget: number | null };
export type UserAssignment = { id: number; project: Ref; user: Ref; is_active: boolean; is_project_manager: boolean; use_default_rates: boolean; hourly_rate: number | null; budget: number | null };
export type ExpenseCategory = { id: number; name: string; unit_name: string | null; unit_price: number | null; is_active: boolean };
export type TimeEntry = {
  id: number; spent_date: string; user: Ref; project: Ref; task: Ref; invoice: { id: number; number: string } | null;
  hours: number; notes: string | null; is_running: boolean; billable: boolean; billable_rate: number | null; cost_rate: number | null;
  approval_status: string;
};
export type Expense = {
  id: number; spent_date: string; user: Ref; project: Ref; expense_category: Ref; invoice: { id: number; number: string } | null;
  units: number | null; total_cost: number; notes: string | null; billable: boolean; reimbursable?: boolean; approval_status: string;
  receipt: { url: string; file_name: string | null; file_size: number | null; content_type: string | null } | null;
};
export type InvoiceLine = { id: number; project: Ref | null; kind: string | null; description: string | null; quantity: number; unit_price: number; amount: number; taxed: boolean; taxed2: boolean };
export type Invoice = {
  id: number; client: Ref; number: string; state: string; subject: string | null; notes: string | null; currency: string | null;
  amount: number; due_amount: number | null; tax: number | null; tax_amount: number | null; tax2: number | null; tax2_amount: number | null;
  discount: number | null; discount_amount: number | null; issue_date: string; due_date: string | null;
  period_start: string | null; period_end: string | null; sent_at: string | null; paid_at: string | null; paid_date: string | null;
  creator: Ref | null; line_items: InvoiceLine[];
};
export type Payment = { id: number; amount: number; paid_at: string | null; paid_date: string | null; notes: string | null };
