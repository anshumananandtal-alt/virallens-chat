export const listChatsQuery = `
  SELECT c.id, c.title, c.created_at, c.updated_at,
         (SELECT count(*)::int FROM messages m WHERE m.chat_id = c.id) AS message_count
  FROM chats c WHERE c.user_id = $1 ORDER BY c.updated_at DESC`;

export const selectReadyDocumentsQuery = `
  SELECT id FROM documents
  WHERE user_id = $1 AND status = 'READY' AND id = ANY($2::uuid[])
  FOR SHARE`;

export const insertChatQuery = `
  INSERT INTO chats (user_id) VALUES ($1)
  RETURNING id, title, created_at, updated_at`;

export const insertChatDocumentQuery = `
  INSERT INTO chat_documents (chat_id, document_id) VALUES ($1, $2)`;

export const getChatDetailsQuery = `
  SELECT c.id, c.title, c.created_at, c.updated_at,
         COALESCE(
           json_agg(json_build_object('id', d.id, 'name', d.name, 'status', d.status))
             FILTER (WHERE d.id IS NOT NULL),
           '[]'
         ) AS documents
  FROM chats c
  LEFT JOIN chat_documents cd ON cd.chat_id = c.id
  LEFT JOIN documents d ON d.id = cd.document_id
  WHERE c.id = $1 AND c.user_id = $2
  GROUP BY c.id`;

export const getOwnedChatQuery = `SELECT id FROM chats WHERE id = $1 AND user_id = $2`;

export const listChatMessagesQuery = `
  SELECT id, role, content, sources, created_at
  FROM messages WHERE chat_id = $1 ORDER BY created_at`;

export const lockChatQuery = `
  SELECT id, title FROM chats WHERE id = $1 AND user_id = $2 FOR UPDATE`;

export const selectChatDocumentsForSearchQuery = `
  SELECT d.id FROM chat_documents cd
  JOIN documents d ON d.id = cd.document_id
  WHERE cd.chat_id = $1 AND d.user_id = $2
    AND d.status = 'READY' AND d.active_version_id IS NOT NULL`;

export const insertUserMessageQuery = `
  INSERT INTO messages (chat_id, role, content) VALUES ($1, 'user', $2)`;

export const retrieveEvidenceQuery = `
  SELECT c.id AS chunk_id, c.document_id, d.name AS document_name,
         v.version_number, c.page_start, c.page_end, c.content,
         1 - (c.embedding <=> $1::vector) AS similarity
  FROM document_chunks c
  JOIN documents d
    ON d.id = c.document_id AND d.active_version_id = c.document_version_id
  JOIN document_versions v
    ON v.id = c.document_version_id AND v.status = 'READY'
  WHERE c.user_id = $2 AND c.document_id = ANY($3::uuid[]) AND d.status = 'READY'
  ORDER BY c.embedding <=> $1::vector
  LIMIT 5`;

export const insertAssistantMessageQuery = `
  INSERT INTO messages (chat_id, role, content, sources)
  VALUES ($1, 'assistant', $2, $3::jsonb)
  RETURNING id, role, content, sources, created_at`;

export const updateChatTitleQuery = `
  UPDATE chats SET title = $2, updated_at = now() WHERE id = $1`;

export const deleteChatQuery = `
  DELETE FROM chats WHERE id = $1 AND user_id = $2 RETURNING id`;
