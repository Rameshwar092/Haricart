CREATE TABLE `shopKycApplications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`phone` varchar(32) NOT NULL,
	`status` enum('mobile_verified','kyc_pending','documents_pending','under_review','rejected','reupload_required','approved','active','suspended') NOT NULL DEFAULT 'mobile_verified',
	`ownerDetails` text,
	`shopDetails` text,
	`bankDetails` text,
	`consentVersion` varchar(16) NOT NULL,
	`consentAt` timestamp NOT NULL DEFAULT (now()),
	`addressVerified` boolean NOT NULL DEFAULT false,
	`statusReason` varchar(500),
	`shopId` int,
	`submittedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `shopKycApplications_id` PRIMARY KEY(`id`),
	CONSTRAINT `shopKycApplications_userId_unique` UNIQUE(`userId`),
	CONSTRAINT `shopKycApplications_phone_unique` UNIQUE(`phone`)
);
--> statement-breakpoint
CREATE TABLE `shopKycDocuments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`applicationId` int NOT NULL,
	`docType` enum('owner_photo','identity','pan','shop_photo','address_proof','ownership_proof','rent_agreement','fssai','gst','trade_license','bank_proof') NOT NULL,
	`fileName` varchar(160) NOT NULL,
	`mimeType` varchar(64) NOT NULL,
	`sizeBytes` int NOT NULL,
	`data` mediumblob NOT NULL,
	`docNumber` varchar(255),
	`expiryDate` varchar(10),
	`status` enum('pending','approved','rejected','reupload_required','superseded') NOT NULL DEFAULT 'pending',
	`rejectionReason` varchar(500),
	`reviewedByUserId` int,
	`reviewedAt` timestamp,
	`lastReminderDays` int,
	`uploadedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `shopKycDocuments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `shopKycEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`applicationId` int NOT NULL,
	`actorUserId` int,
	`action` varchar(64) NOT NULL,
	`note` varchar(500),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `shopKycEvents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `shopKycDocuments_application_idx` ON `shopKycDocuments` (`applicationId`);--> statement-breakpoint
CREATE INDEX `shopKycEvents_application_idx` ON `shopKycEvents` (`applicationId`);