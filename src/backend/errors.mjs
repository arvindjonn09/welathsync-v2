export class AppError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message, details = undefined) {
    super("VALIDATION_ERROR", message, 422, details);
  }
}

export class PermissionError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super("PERMISSION_DENIED", message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(entityName) {
    super("NOT_FOUND", `${entityName} was not found.`, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message, details = undefined) {
    super("CONFLICT", message, 409, details);
  }
}
