-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('MALE', 'FEMALE', 'UNDEFINED');

-- CreateEnum
CREATE TYPE "PigeonRole" AS ENUM ('SEDUCTOR', 'REPRODUCTOR', 'CORREDOR', 'CAPTURE', 'CHICK', 'UNDEFINED');

-- CreateEnum
CREATE TYPE "PigeonStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "BajaType" AS ENUM ('DEATH', 'LOSS', 'SALE');

-- CreateEnum
CREATE TYPE "BreedingState" AS ENUM ('CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('PURCHASE', 'SALE');

-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('PIGEON', 'ARTICLE');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('BREEDING_EGG', 'BREEDING_HATCH', 'BREEDING_BAND', 'BREEDING_COLOR', 'BREEDING_SEX', 'BREEDING_COMPLETE', 'TREATMENT_START', 'TREATMENT_DAILY', 'TREATMENT_END', 'TREATMENT_MISSED', 'GENERAL');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TreatmentPlanType" AS ENUM ('START_REMINDER', 'DAILY_REMINDER', 'END_NOTIFICATION', 'MISSED_ALERT');

-- CreateEnum
CREATE TYPE "TreatmentPlanStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConfigurableListType" AS ENUM ('PIGEON_COLORS', 'PIGEON_BREEDS', 'CUSTOM_ROLES', 'WEATHER_CONDITIONS', 'ARTICLE_CATEGORIES', 'DISEASES', 'MEDICATIONS');

-- CreateEnum
CREATE TYPE "HistoryModule" AS ENUM ('GENERAL', 'BREEDING', 'TREATMENT', 'CAPTURE', 'BAJA', 'REACTIVATION', 'PURCHASE', 'SALE');

-- CreateEnum
CREATE TYPE "HistoryAction" AS ENUM ('CREATED', 'UPDATED', 'DELETED', 'BAJA_DEATH', 'BAJA_LOSS', 'BAJA_SALE', 'RECOVERED', 'BORN');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "telegramId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "loftName" TEXT,
    "loftPhoto" TEXT,
    "location" TEXT,
    "googleEmail" TEXT,
    "googleToken" TEXT,
    "isDarkMode" BOOLEAN NOT NULL DEFAULT false,
    "reducedMotion" BOOLEAN NOT NULL DEFAULT false,
    "tipsCompleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pigeons" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "breed" TEXT,
    "sex" "Sex" NOT NULL DEFAULT 'UNDEFINED',
    "birthDate" TIMESTAMP(3),
    "role" "PigeonRole" NOT NULL DEFAULT 'UNDEFINED',
    "motherId" TEXT,
    "fatherId" TEXT,
    "photo" TEXT,
    "observations" TEXT,
    "status" "PigeonStatus" NOT NULL DEFAULT 'ACTIVE',
    "bajaType" "BajaType",
    "bajaDate" TIMESTAMP(3),
    "bajaReason" TEXT,
    "birthBreedingId" TEXT,
    "colorEditableAt" TIMESTAMP(3),
    "sexEditableAt" TIMESTAMP(3),
    "roleEditableAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pigeons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "breedings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "maleId" TEXT NOT NULL,
    "femaleId" TEXT NOT NULL,
    "firstEggDate" TIMESTAMP(3),
    "secondEggDate" TIMESTAMP(3),
    "expectedHatchDate" TIMESTAMP(3),
    "useFosters" BOOLEAN NOT NULL DEFAULT false,
    "fosterMaleId" TEXT,
    "fosterFemaleId" TEXT,
    "state" "BreedingState" NOT NULL DEFAULT 'CROSS_REGISTERED',
    "notes" TEXT,
    "failedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "breedings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treatments" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "disease" TEXT NOT NULL,
    "medication" TEXT NOT NULL,
    "dosage" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "duration" INTEGER NOT NULL,
    "veterinarian" TEXT,
    "observations" TEXT,
    "isAllLoft" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "treatments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treatment_pigeons" (
    "id" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "treatment_pigeons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treatment_plans" (
    "id" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "plannedDate" TIMESTAMP(3) NOT NULL,
    "plannedTime" TEXT,
    "type" "TreatmentPlanType" NOT NULL DEFAULT 'DAILY_REMINDER',
    "status" "TreatmentPlanStatus" NOT NULL DEFAULT 'PENDING',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "treatment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "captures" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "capturerPigeonId" TEXT NOT NULL,
    "capturedName" TEXT NOT NULL,
    "ringNumber" TEXT,
    "capturedColor" TEXT NOT NULL,
    "capturedSex" "Sex" NOT NULL DEFAULT 'UNDEFINED',
    "capturedBreed" TEXT,
    "captureDate" TIMESTAMP(3) NOT NULL,
    "captureTime" TEXT,
    "weatherConditions" TEXT,
    "observations" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "captures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "TransactionType" NOT NULL,
    "itemType" "ItemType" NOT NULL,
    "pigeonId" TEXT,
    "pigeonName" TEXT,
    "pigeonColor" TEXT,
    "pigeonSex" "Sex",
    "pigeonRole" "PigeonRole",
    "pigeonBirthDate" TIMESTAMP(3),
    "pigeonPhoto" TEXT,
    "pigeonObservations" TEXT,
    "articleName" TEXT,
    "articleCategory" TEXT,
    "articleDescription" TEXT,
    "value" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "contact" TEXT,
    "observations" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "actionUrl" TEXT,
    "relatedId" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "licenseKey" TEXT NOT NULL,
    "deviceFingerprint" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configurable_lists" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listType" "ConfigurableListType" NOT NULL,
    "value" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "configurable_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pigeon_profile_history" (
    "id" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "module" "HistoryModule" NOT NULL,
    "action" "HistoryAction" NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" TEXT,
    "relatedId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pigeon_profile_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monthly_statistics" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "totalPigeons" INTEGER NOT NULL DEFAULT 0,
    "activePigeons" INTEGER NOT NULL DEFAULT 0,
    "inactivePigeons" INTEGER NOT NULL DEFAULT 0,
    "totalCaptures" INTEGER NOT NULL DEFAULT 0,
    "totalBreeding" INTEGER NOT NULL DEFAULT 0,
    "completedBreeding" INTEGER NOT NULL DEFAULT 0,
    "totalTreatments" INTEGER NOT NULL DEFAULT 0,
    "totalIncome" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "totalExpenses" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monthly_statistics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_telegramId_key" ON "users"("telegramId");

-- CreateIndex
CREATE INDEX "pigeons_userId_idx" ON "pigeons"("userId");

-- CreateIndex
CREATE INDEX "pigeons_status_idx" ON "pigeons"("status");

-- CreateIndex
CREATE INDEX "pigeons_role_idx" ON "pigeons"("role");

-- CreateIndex
CREATE INDEX "pigeons_sex_idx" ON "pigeons"("sex");

-- CreateIndex
CREATE INDEX "pigeons_motherId_idx" ON "pigeons"("motherId");

-- CreateIndex
CREATE INDEX "pigeons_fatherId_idx" ON "pigeons"("fatherId");

-- CreateIndex
CREATE INDEX "breedings_userId_idx" ON "breedings"("userId");

-- CreateIndex
CREATE INDEX "breedings_state_idx" ON "breedings"("state");

-- CreateIndex
CREATE INDEX "breedings_maleId_idx" ON "breedings"("maleId");

-- CreateIndex
CREATE INDEX "breedings_femaleId_idx" ON "breedings"("femaleId");

-- CreateIndex
CREATE INDEX "treatments_userId_idx" ON "treatments"("userId");

-- CreateIndex
CREATE INDEX "treatments_startDate_idx" ON "treatments"("startDate");

-- CreateIndex
CREATE INDEX "treatments_endDate_idx" ON "treatments"("endDate");

-- CreateIndex
CREATE INDEX "treatment_pigeons_treatmentId_idx" ON "treatment_pigeons"("treatmentId");

-- CreateIndex
CREATE INDEX "treatment_pigeons_pigeonId_idx" ON "treatment_pigeons"("pigeonId");

-- CreateIndex
CREATE UNIQUE INDEX "treatment_pigeons_treatmentId_pigeonId_key" ON "treatment_pigeons"("treatmentId", "pigeonId");

-- CreateIndex
CREATE INDEX "treatment_plans_treatmentId_idx" ON "treatment_plans"("treatmentId");

-- CreateIndex
CREATE INDEX "treatment_plans_plannedDate_idx" ON "treatment_plans"("plannedDate");

-- CreateIndex
CREATE INDEX "treatment_plans_status_idx" ON "treatment_plans"("status");

-- CreateIndex
CREATE INDEX "captures_userId_idx" ON "captures"("userId");

-- CreateIndex
CREATE INDEX "captures_capturerPigeonId_idx" ON "captures"("capturerPigeonId");

-- CreateIndex
CREATE INDEX "captures_captureDate_idx" ON "captures"("captureDate");

-- CreateIndex
CREATE INDEX "transactions_userId_idx" ON "transactions"("userId");

-- CreateIndex
CREATE INDEX "transactions_type_idx" ON "transactions"("type");

-- CreateIndex
CREATE INDEX "transactions_itemType_idx" ON "transactions"("itemType");

-- CreateIndex
CREATE INDEX "transactions_createdAt_idx" ON "transactions"("createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_idx" ON "notifications"("userId");

-- CreateIndex
CREATE INDEX "notifications_status_idx" ON "notifications"("status");

-- CreateIndex
CREATE INDEX "notifications_scheduledAt_idx" ON "notifications"("scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "licenses_licenseKey_key" ON "licenses"("licenseKey");

-- CreateIndex
CREATE INDEX "licenses_licenseKey_idx" ON "licenses"("licenseKey");

-- CreateIndex
CREATE INDEX "licenses_isActive_idx" ON "licenses"("isActive");

-- CreateIndex
CREATE INDEX "configurable_lists_userId_idx" ON "configurable_lists"("userId");

-- CreateIndex
CREATE INDEX "configurable_lists_listType_idx" ON "configurable_lists"("listType");

-- CreateIndex
CREATE UNIQUE INDEX "configurable_lists_userId_listType_value_key" ON "configurable_lists"("userId", "listType", "value");

-- CreateIndex
CREATE INDEX "pigeon_profile_history_pigeonId_idx" ON "pigeon_profile_history"("pigeonId");

-- CreateIndex
CREATE INDEX "pigeon_profile_history_module_idx" ON "pigeon_profile_history"("module");

-- CreateIndex
CREATE INDEX "pigeon_profile_history_createdAt_idx" ON "pigeon_profile_history"("createdAt");

-- CreateIndex
CREATE INDEX "monthly_statistics_userId_idx" ON "monthly_statistics"("userId");

-- CreateIndex
CREATE INDEX "monthly_statistics_year_idx" ON "monthly_statistics"("year");

-- CreateIndex
CREATE INDEX "monthly_statistics_month_idx" ON "monthly_statistics"("month");

-- CreateIndex
CREATE UNIQUE INDEX "monthly_statistics_userId_year_month_key" ON "monthly_statistics"("userId", "year", "month");

-- AddForeignKey
ALTER TABLE "pigeons" ADD CONSTRAINT "pigeons_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pigeons" ADD CONSTRAINT "pigeons_motherId_fkey" FOREIGN KEY ("motherId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pigeons" ADD CONSTRAINT "pigeons_fatherId_fkey" FOREIGN KEY ("fatherId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pigeons" ADD CONSTRAINT "pigeons_birthBreedingId_fkey" FOREIGN KEY ("birthBreedingId") REFERENCES "breedings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breedings" ADD CONSTRAINT "breedings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breedings" ADD CONSTRAINT "breedings_maleId_fkey" FOREIGN KEY ("maleId") REFERENCES "pigeons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breedings" ADD CONSTRAINT "breedings_femaleId_fkey" FOREIGN KEY ("femaleId") REFERENCES "pigeons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breedings" ADD CONSTRAINT "breedings_fosterMaleId_fkey" FOREIGN KEY ("fosterMaleId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breedings" ADD CONSTRAINT "breedings_fosterFemaleId_fkey" FOREIGN KEY ("fosterFemaleId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatments" ADD CONSTRAINT "treatments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_pigeons" ADD CONSTRAINT "treatment_pigeons_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "treatments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_pigeons" ADD CONSTRAINT "treatment_pigeons_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_plans" ADD CONSTRAINT "treatment_plans_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "treatments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captures" ADD CONSTRAINT "captures_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captures" ADD CONSTRAINT "captures_capturerPigeonId_fkey" FOREIGN KEY ("capturerPigeonId") REFERENCES "pigeons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configurable_lists" ADD CONSTRAINT "configurable_lists_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pigeon_profile_history" ADD CONSTRAINT "pigeon_profile_history_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monthly_statistics" ADD CONSTRAINT "monthly_statistics_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

