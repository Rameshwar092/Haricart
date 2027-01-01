CREATE TABLE `deviceTokens` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`token` text NOT NULL,
	`tokenHash` varchar(64) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `deviceTokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `deviceTokens_tokenHash_unique` UNIQUE(`tokenHash`)
);
--> statement-breakpoint
CREATE TABLE `marketNotifications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`event` enum('open','closed') NOT NULL,
	`triggeredBy` enum('schedule','manual') NOT NULL,
	`title` varchar(160) NOT NULL,
	`body` text NOT NULL,
	`status` enum('sending','sent','partial','failed','not_configured') NOT NULL,
	`recipientCount` int NOT NULL DEFAULT 0,
	`deviceCount` int NOT NULL DEFAULT 0,
	`sentCount` int NOT NULL DEFAULT 0,
	`failedCount` int NOT NULL DEFAULT 0,
	`error` varchar(255),
	`createdByUserId` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `marketNotifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `deviceTokens_userId_idx` ON `deviceTokens` (`userId`);