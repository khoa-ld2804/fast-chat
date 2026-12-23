/* Collaborative document contracts. */

export interface Document {
  roomId: string;
  title: string;
  bodyMarkdown: string;
  revision: number;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
}

export interface GetDocumentRequest {
  roomId: string;
}

export interface GetDocumentResponse {
  document: Document;
}

export interface UpdateDocumentRequest {
  roomId: string;
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
}

export interface UpdateDocumentResponse {
  document: Document;
}
