-- CreateTable
CREATE TABLE "goals" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "indicator_year_id" TEXT NOT NULL,
    "baseline_value" DOUBLE PRECISION,
    "baseline_source" TEXT,
    "previous_period_value" DOUBLE PRECISION,
    "target_value" DOUBLE PRECISION,
    "justification" TEXT,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "monitor_user_id" TEXT,
    "monitor_name" TEXT,
    "monitor_frequency" TEXT,
    "resources_needed" TEXT,
    "obstacles" TEXT,
    "plan_b" TEXT,
    "what_is_missing" TEXT,
    "proof_method" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_entries" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "goal_id" TEXT NOT NULL,
    "church_id" TEXT,
    "entry_date" TIMESTAMP(3) NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "strategies" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "goal_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "strategies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "strategy_actions" (
    "strategy_id" TEXT NOT NULL,
    "action_id" TEXT NOT NULL,

    CONSTRAINT "strategy_actions_pkey" PRIMARY KEY ("strategy_id","action_id")
);

-- CreateTable
CREATE TABLE "goal_church_targets" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "goal_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "target_value" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goal_church_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_milestones" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "goal_id" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "expected_value" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "goals_indicator_year_id_key" ON "goals"("indicator_year_id");

-- CreateIndex
CREATE INDEX "goals_district_id_idx" ON "goals"("district_id");

-- CreateIndex
CREATE INDEX "goal_entries_district_id_goal_id_entry_date_idx" ON "goal_entries"("district_id", "goal_id", "entry_date");

-- CreateIndex
CREATE INDEX "goal_entries_church_id_idx" ON "goal_entries"("church_id");

-- CreateIndex
CREATE INDEX "strategies_goal_id_sort_order_idx" ON "strategies"("goal_id", "sort_order");

-- CreateIndex
CREATE INDEX "goal_church_targets_district_id_idx" ON "goal_church_targets"("district_id");

-- CreateIndex
CREATE UNIQUE INDEX "goal_church_targets_goal_id_church_id_key" ON "goal_church_targets"("goal_id", "church_id");

-- CreateIndex
CREATE INDEX "goal_milestones_district_id_idx" ON "goal_milestones"("district_id");

-- CreateIndex
CREATE UNIQUE INDEX "goal_milestones_goal_id_month_key" ON "goal_milestones"("goal_id", "month");

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_indicator_year_id_fkey" FOREIGN KEY ("indicator_year_id") REFERENCES "indicator_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_monitor_user_id_fkey" FOREIGN KEY ("monitor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_entries" ADD CONSTRAINT "goal_entries_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_entries" ADD CONSTRAINT "goal_entries_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_entries" ADD CONSTRAINT "goal_entries_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_entries" ADD CONSTRAINT "goal_entries_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "strategies" ADD CONSTRAINT "strategies_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "strategies" ADD CONSTRAINT "strategies_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "strategy_actions" ADD CONSTRAINT "strategy_actions_strategy_id_fkey" FOREIGN KEY ("strategy_id") REFERENCES "strategies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "strategy_actions" ADD CONSTRAINT "strategy_actions_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "actions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_church_targets" ADD CONSTRAINT "goal_church_targets_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_church_targets" ADD CONSTRAINT "goal_church_targets_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_church_targets" ADD CONSTRAINT "goal_church_targets_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

