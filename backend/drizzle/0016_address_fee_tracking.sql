CREATE TABLE `deliveryLocations` (
	`userId` int NOT NULL,
	`latitude` decimal(10,7) NOT NULL,
	`longitude` decimal(10,7) NOT NULL,
	`accuracyMeters` int,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `deliveryLocations_userId` PRIMARY KEY(`userId`)
);
--> statement-breakpoint
ALTER TABLE `orders` ADD `customerName` varchar(160);--> statement-breakpoint
ALTER TABLE `orders` ADD `deliveryAddress` varchar(700);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `houseNumber` varchar(32);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `society` varchar(120);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `area` varchar(120);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `pinCode` varchar(10);--> statement-breakpoint
ALTER TABLE `residentProfiles` ADD `fullAddress` varchar(500);