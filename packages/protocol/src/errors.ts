import { Schema } from "effect";

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("NotFoundError", {
  message: Schema.String,
  resource: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
}) {}

export class ConflictError extends Schema.TaggedError<ConflictError>()("ConflictError", {
  message: Schema.String,
  resource: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
}) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  {
    message: Schema.String,
  },
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()("ValidationError", {
  message: Schema.String,
  field: Schema.optionalKey(Schema.String),
}) {}

export class GitHubApiError extends Schema.TaggedError<GitHubApiError>()("GitHubApiError", {
  message: Schema.String,
  status: Schema.optionalKey(Schema.Number),
}) {}

export class StorageError extends Schema.TaggedError<StorageError>()("StorageError", {
  message: Schema.String,
}) {}
