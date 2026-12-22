CREATE TABLE `deliveryOffers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int NOT NULL,
	`riderUserId` int NOT NULL,
	`status` enum('offered','accepted','rejected','expired','cancelled') NOT NULL DEFAULT 'offered',
	`distanceMeters` int,
	`offeredAt` timestamp NOT NULL DEFAULT (now()),
	`expiresAt` timestamp NOT NULL,
	`respondedAt` timestamp,
	CONSTRAINT `deliveryOffers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `riderInvites` (
	`id` int AUTO_INCREMENT NOT NULL,
	`token` varchar(64) NOT NULL,
	`createdByUserId` int NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`revokedAt` timestamp,
	`registrations` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `riderInvites_id` PRIMARY KEY(`id`),
	CONSTRAINT `riderInvites_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `accountStatus` enum('active','pending','suspended','deactivated','rejected') NOT NULL DEFAULT 'active';--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `photoUrl` varchar(300);--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `vehicleType` enum('motorcycle','electric_scooty','bicycle','electric_bicycle');--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `licenceNumber` varchar(40);--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `vehicleNumber` varchar(20);--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `address` varchar(500);--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `emergencyContactName` varchar(120);--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `emergencyContactPhone` varchar(32);--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `registrationSource` enum('admin','link') DEFAULT 'admin' NOT NULL;--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `reviewedByUserId` int;--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `reviewedAt` timestamp;--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `onDuty` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `deliveryPartners` ADD `dutyChangedAt` timestamp;--> statement-breakpoint
ALTER TABLE `orders` ADD `deliveryOtp` varchar(6);--> statement-breakpoint
ALTER TABLE `orders` ADD `deliveryOtpAttempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `deliveryPhotoUrl` varchar(300);--> statement-breakpoint
ALTER TABLE `orders` ADD `deliveryLatitude` decimal(10,7);--> statement-breakpoint
ALTER TABLE `orders` ADD `deliveryLongitude` decimal(10,7);--> statement-breakpoint
ALTER TABLE `orders` ADD `riderPayout` decimal(10,2);--> statement-breakpoint
ALTER TABLE `orders` ADD `dispatchState` varchar(16);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `latitude` decimal(10,7);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `longitude` decimal(10,7);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `locationAccuracyMeters` int;--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `locationCapturedAt` timestamp;--> statement-breakpoint
CREATE INDEX `deliveryOffers_order_status_idx` ON `deliveryOffers` (`orderId`,`status`);--> statement-breakpoint
CREATE INDEX `deliveryOffers_rider_status_idx` ON `deliveryOffers` (`riderUserId`,`status`);    