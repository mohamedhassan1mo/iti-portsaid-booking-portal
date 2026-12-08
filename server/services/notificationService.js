import { query } from "../db.js";

function mapNotificationRow(row) {
  return {
    id: Number(row.id),
    title: row.title,
    message: row.message,
    createdAt: row.created_at,
    isRead: Boolean(row.is_read),
  };
}

export async function createNotification(userId, title, message) {
  const result = await query(
    `INSERT INTO notifications (user_id, title, message, is_read, created_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [userId, title, message, false, new Date().toISOString()]
  );
  return mapNotificationRow(result.rows[0]);
}

export async function getUserNotifications(userId) {
  const result = await query(
    `SELECT id, title, message, is_read, created_at
     FROM notifications
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  return result.rows.map(mapNotificationRow);
}

export async function markNotificationAsRead(notificationId, userId) {
  await query(
    `UPDATE notifications SET is_read = $1 WHERE id = $2 AND user_id = $3`,
    [true, notificationId, userId]
  );
}

export async function markAllNotificationsAsRead(userId) {
  await query(
    `UPDATE notifications SET is_read = $1 WHERE user_id = $2 AND is_read = $3`,
    [true, userId, false]
  );
}
