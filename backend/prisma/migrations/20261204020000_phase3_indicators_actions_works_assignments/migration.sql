-- CreateEnum
CREATE TYPE "ActionStatus" AS ENUM ('IDEA', 'PLANNED', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DurationUnit" AS ENUM ('HOURS', 'DAYS', 'WEEKS');

-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "OccurrenceStatus" AS ENUM ('PLANNED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AssignmentRole" AS ENUM ('OWNER', 'PARTICIPANT');

-- CreateEnum
CREATE TYPE "AssignmentTargetType" AS ENUM ('INDICATOR_YEAR', 'ACTION', 'CHECKLIST_ITEM');

-- CreateEnum
CREATE TYPE "AttachmentTargetType" AS ENUM ('ACTION', 'CONSTRUCTION_PROJECT');

-- CreateTable
CREATE TABLE "district_indicator_configs" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "indicator_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "measurement_type" "MeasurementType",
    "number_mode" "NumberMode",
    "custom_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "district_indicator_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "indicator_years" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "indicator_id" TEXT NOT NULL,
    "year_index" INTEGER NOT NULL,
    "calendar_year" INTEGER NOT NULL,
    "notes" TEXT,
    "recurrence_frequency" "RecurrenceFrequency",
    "recurrence_day_of_week" INTEGER,
    "recurrence_day_of_month" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "indicator_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actions" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "indicator_year_id" TEXT NOT NULL,
    "ministry_area_id" TEXT,
    "title" TEXT NOT NULL,
    "status" "ActionStatus" NOT NULL DEFAULT 'IDEA',
    "is_template" BOOLEAN NOT NULL DEFAULT false,
    "target_audience" TEXT,
    "expected_people" INTEGER,
    "start_date" TIMESTAMP(3),
    "end_date" TIMESTAMP(3),
    "is_date_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "start_time" TEXT,
    "recurrence_note" TEXT,
    "church_id" TEXT,
    "custom_location" TEXT,
    "address" TEXT,
    "online_link" TEXT,
    "responsible_user_id" TEXT,
    "responsible_external_name" TEXT,
    "external_team" TEXT,
    "guest_name" TEXT,
    "duration_value" INTEGER,
    "duration_unit" "DurationUnit",
    "objective" TEXT,
    "expected_result" TEXT,
    "budget_planned_cents" INTEGER NOT NULL DEFAULT 0,
    "budget_spent_cents" INTEGER NOT NULL DEFAULT 0,
    "materials" TEXT,
    "funding_source" TEXT,
    "risks_obstacles" TEXT,
    "plan_b" TEXT,
    "observations" TEXT,
    "actual_date" TIMESTAMP(3),
    "actual_participants" INTEGER,
    "actual_result" TEXT,
    "learnings" TEXT,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "action_churches" (
    "action_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,

    CONSTRAINT "action_churches_pkey" PRIMARY KEY ("action_id","church_id")
);

-- CreateTable
CREATE TABLE "action_steps" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "action_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "responsible_name" TEXT,
    "due_date" TIMESTAMP(3),
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "action_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_items" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "action_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "responsible_user_id" TEXT,
    "responsible_external_name" TEXT,
    "due_date" TIMESTAMP(3),
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolved_at" TIMESTAMP(3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "action_occurrences" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "indicator_year_id" TEXT NOT NULL,
    "action_id" TEXT,
    "title" TEXT NOT NULL,
    "scheduled_date" TIMESTAMP(3) NOT NULL,
    "actual_date" TIMESTAMP(3),
    "status" "OccurrenceStatus" NOT NULL DEFAULT 'PLANNED',
    "participants_count" INTEGER,
    "notes" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "action_occurrences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "construction_projects" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "indicator_year_id" TEXT NOT NULL,
    "church_id" TEXT,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "budget_planned_cents" INTEGER NOT NULL DEFAULT 0,
    "budget_spent_cents" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "construction_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_stages" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weight_percent" INTEGER NOT NULL,
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMP(3),
    "notes" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignments" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "target_type" "AssignmentTargetType" NOT NULL,
    "indicator_year_id" TEXT,
    "action_id" TEXT,
    "checklist_item_id" TEXT,
    "role" "AssignmentRole" NOT NULL DEFAULT 'PARTICIPANT',
    "assigned_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "target_type" "AttachmentTargetType" NOT NULL,
    "action_id" TEXT,
    "construction_project_id" TEXT,
    "original_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_path" TEXT NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "annual_reviews" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "year_index" INTEGER NOT NULL,
    "calendar_year" INTEGER NOT NULL,
    "review_date" TIMESTAMP(3),
    "participants" TEXT,
    "assessment" TEXT,
    "next_steps" TEXT,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "annual_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "district_indicator_configs_district_id_idx" ON "district_indicator_configs"("district_id");

-- CreateIndex
CREATE UNIQUE INDEX "district_indicator_configs_district_id_indicator_id_key" ON "district_indicator_configs"("district_id", "indicator_id");

-- CreateIndex
CREATE INDEX "indicator_years_district_id_year_index_idx" ON "indicator_years"("district_id", "year_index");

-- CreateIndex
CREATE UNIQUE INDEX "indicator_years_district_id_indicator_id_year_index_key" ON "indicator_years"("district_id", "indicator_id", "year_index");

-- CreateIndex
CREATE INDEX "actions_district_id_indicator_year_id_deleted_at_idx" ON "actions"("district_id", "indicator_year_id", "deleted_at");

-- CreateIndex
CREATE INDEX "actions_district_id_status_deleted_at_idx" ON "actions"("district_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "action_steps_action_id_sort_order_idx" ON "action_steps"("action_id", "sort_order");

-- CreateIndex
CREATE INDEX "checklist_items_action_id_sort_order_idx" ON "checklist_items"("action_id", "sort_order");

-- CreateIndex
CREATE INDEX "checklist_items_district_id_resolved_idx" ON "checklist_items"("district_id", "resolved");

-- CreateIndex
CREATE INDEX "action_occurrences_district_id_indicator_year_id_scheduled__idx" ON "action_occurrences"("district_id", "indicator_year_id", "scheduled_date");

-- CreateIndex
CREATE INDEX "construction_projects_district_id_indicator_year_id_deleted_idx" ON "construction_projects"("district_id", "indicator_year_id", "deleted_at");

-- CreateIndex
CREATE INDEX "project_stages_project_id_sort_order_idx" ON "project_stages"("project_id", "sort_order");

-- CreateIndex
CREATE INDEX "assignments_district_id_user_id_idx" ON "assignments"("district_id", "user_id");

-- CreateIndex
CREATE INDEX "assignments_action_id_idx" ON "assignments"("action_id");

-- CreateIndex
CREATE INDEX "assignments_indicator_year_id_idx" ON "assignments"("indicator_year_id");

-- CreateIndex
CREATE INDEX "assignments_checklist_item_id_idx" ON "assignments"("checklist_item_id");

-- CreateIndex
CREATE INDEX "attachments_district_id_action_id_idx" ON "attachments"("district_id", "action_id");

-- CreateIndex
CREATE INDEX "attachments_district_id_construction_project_id_idx" ON "attachments"("district_id", "construction_project_id");

-- CreateIndex
CREATE UNIQUE INDEX "annual_reviews_district_id_year_index_key" ON "annual_reviews"("district_id", "year_index");

-- AddForeignKey
ALTER TABLE "district_indicator_configs" ADD CONSTRAINT "district_indicator_configs_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "district_indicator_configs" ADD CONSTRAINT "district_indicator_configs_indicator_id_fkey" FOREIGN KEY ("indicator_id") REFERENCES "indicators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indicator_years" ADD CONSTRAINT "indicator_years_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indicator_years" ADD CONSTRAINT "indicator_years_indicator_id_fkey" FOREIGN KEY ("indicator_id") REFERENCES "indicators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_indicator_year_id_fkey" FOREIGN KEY ("indicator_year_id") REFERENCES "indicator_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_ministry_area_id_fkey" FOREIGN KEY ("ministry_area_id") REFERENCES "ministry_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_responsible_user_id_fkey" FOREIGN KEY ("responsible_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_churches" ADD CONSTRAINT "action_churches_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_churches" ADD CONSTRAINT "action_churches_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_steps" ADD CONSTRAINT "action_steps_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_steps" ADD CONSTRAINT "action_steps_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_responsible_user_id_fkey" FOREIGN KEY ("responsible_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_occurrences" ADD CONSTRAINT "action_occurrences_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_occurrences" ADD CONSTRAINT "action_occurrences_indicator_year_id_fkey" FOREIGN KEY ("indicator_year_id") REFERENCES "indicator_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_occurrences" ADD CONSTRAINT "action_occurrences_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "construction_projects" ADD CONSTRAINT "construction_projects_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "construction_projects" ADD CONSTRAINT "construction_projects_indicator_year_id_fkey" FOREIGN KEY ("indicator_year_id") REFERENCES "indicator_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "construction_projects" ADD CONSTRAINT "construction_projects_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_stages" ADD CONSTRAINT "project_stages_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_stages" ADD CONSTRAINT "project_stages_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "construction_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_indicator_year_id_fkey" FOREIGN KEY ("indicator_year_id") REFERENCES "indicator_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_checklist_item_id_fkey" FOREIGN KEY ("checklist_item_id") REFERENCES "checklist_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_construction_project_id_fkey" FOREIGN KEY ("construction_project_id") REFERENCES "construction_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "annual_reviews" ADD CONSTRAINT "annual_reviews_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "annual_reviews" ADD CONSTRAINT "annual_reviews_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

