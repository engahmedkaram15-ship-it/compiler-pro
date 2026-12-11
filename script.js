"use strict";

const sampleProgram = `using System;

class Program {
  static void Main() {
    int count = 3;
    float step = 1.5;
    string message = "Count: ";

    while (count > 0) {
      Console.WriteLine(message + count);
      count = count - 1;
    }

    if (count == 0) {
      Console.WriteLine("Finished");
    } else {
      Console.WriteLine("Something went wrong");
    }
  }
}`;

const phaseNames = {
  lexical: "Lexical Analysis",
  syntax: "Syntax Analysis",
  semantic: "Semantic Analysis",
  symbols: "Symbol Table",
  intermediate: "Intermediate Code",
  optimization: "Code Optimization",
  generation: "Code Generation"
};
const keywords = new Set(["int", "float", "bool", "string", "if", "else", "while", "using", "class", "static", "void"]);
const operators = ["==", "!=", "<=", ">=", "&&", "||", "+", "-", "*", "/", "%", "<", ">", "!", "="];
const sourceEditor = document.getElementById("source-code");

class CompilerError extends Error {
  constructor(phase, message, token) {
    super(message);
    this.name = "CompilerError";
    this.phase = phase;
    this.line = token ? token.line : null;
    this.column = token ? token.column : null;
  }
}

function lex(source) {
  // The lexer turns source characters into typed tokens and reports invalid characters early.
  const tokens = [];
  let index = 0;
  let line = 1;
  let column = 1;

  function advance() {
    const character = source[index++];
    if (character === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return character;
  }

  function add(type, value, startLine, startColumn) {
    tokens.push({ type, value, line: startLine, column: startColumn });
  }

  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character)) {
      advance();
      continue;
    }
    if (character === "/" && source[index + 1] === "/") {
      while (index < source.length && source[index] !== "\n") advance();
      continue;
    }

    const startLine = line;
    const startColumn = column;

    if (/[A-Za-z_]/.test(character)) {
      let value = "";
      while (index < source.length && /[A-Za-z0-9_]/.test(source[index])) value += advance();
      const type = value === "true" || value === "false" ? "VALUE" : keywords.has(value) ? "KEYWORD" : "IDENTIFIER";
      add(type, value, startLine, startColumn);
      continue;
    }

    if (/[0-9]/.test(character)) {
      let value = "";
      while (index < source.length && /[0-9]/.test(source[index])) value += advance();
      let type = "INT";
      if (source[index] === "." && /[0-9]/.test(source[index + 1] || "")) {
        type = "FLOAT";
        value += advance();
        while (index < source.length && /[0-9]/.test(source[index])) value += advance();
      }
      add(type, value, startLine, startColumn);
      continue;
    }

    if (character === '"') {
      advance();
      let value = "";
      let closed = false;
      while (index < source.length) {
        const next = advance();
        if (next === '"') {
          closed = true;
          break;
        }
        if (next === "\n") {
          throw new CompilerError("Lexical Analysis", `Unterminated string literal at line ${startLine}, column ${startColumn}.`);
        }
        if (next === "\\") {
          if (index >= source.length) break;
          const escaped = advance();
          const escapes = { n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\" };
          if (!Object.prototype.hasOwnProperty.call(escapes, escaped)) {
            throw new CompilerError("Lexical Analysis", `Unsupported escape sequence \\${escaped} at line ${line}, column ${column - 2}.`);
          }
          value += escapes[escaped];
        } else {
          value += next;
        }
      }
      if (!closed) throw new CompilerError("Lexical Analysis", `Unterminated string literal at line ${startLine}, column ${startColumn}.`);
      add("STRING", value, startLine, startColumn);
      continue;
    }

    const operator = operators.find(candidate => source.startsWith(candidate, index));
    if (operator) {
      for (let count = 0; count < operator.length; count += 1) advance();
      add("SYMBOL", operator, startLine, startColumn);
      continue;
    }
    if ("{}();,. ".includes(character) && character !== " ") {
      advance();
      add("SYMBOL", character, startLine, startColumn);
      continue;
    }
    throw new CompilerError("Lexical Analysis", `Unexpected character ${JSON.stringify(character)} at line ${line}, column ${column}.`);
  }

  tokens.push({ type: "EOF", value: "<end of file>", line, column });
  return tokens;
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.position = 0;
  }

  current() { return this.tokens[this.position]; }
  at(value) { return this.current().value === value; }
  match(value) {
    if (!this.at(value)) return false;
    this.position += 1;
    return true;
  }
  expect(value, description) {
    if (!this.at(value)) {
      const token = this.current();
      throw new CompilerError("Syntax Analysis", `Expected ${description || JSON.stringify(value)}, found ${JSON.stringify(token.value)} at line ${token.line}, column ${token.column}.`, token);
    }
    return this.tokens[this.position++];
  }

  // The parser is recursive descent for statements and precedence climbing for expressions.
  parse() {
    const start = this.position;
    if (this.at("using")) {
      this.position += 1;
      if (this.at("System")) {
        this.position += 1;
        this.expect(";", "';'");
      } else {
        this.position = start;
      }
    }

    if (this.isMainWrapper()) {
      this.expect("class");
      this.expect("Program", "class name 'Program'");
      this.expect("{");
      this.expect("static");
      this.expect("void");
      this.expect("Main");
      this.expect("(");
      this.expect(")");
      this.expect("{");
      const body = this.parseStatementsUntil("}");
      this.expect("}", "closing brace for Main");
      this.expect("}", "closing brace for Program");
      this.expect("<end of file>", "end of file");
      return { kind: "Program", statements: body };
    }

    this.position = start;
    const statements = this.parseStatementsUntil("<end of file>");
    this.expect("<end of file>", "end of file");
    return { kind: "Program", statements };
  }

  isMainWrapper() {
    const expected = ["class", "Program", "{", "static", "void", "Main", "(", ")", "{"];
    return expected.every((value, offset) => this.tokens[this.position + offset] && this.tokens[this.position + offset].value === value);
  }

  parseStatementsUntil(endValue) {
    const statements = [];
    while (!this.at(endValue) && !this.at("<end of file>")) statements.push(this.parseStatement());
    if (endValue !== "<end of file>" && this.at("<end of file>")) this.expect(endValue, "closing brace");
    return statements;
  }

  parseStatement() {
    if (this.at("{")) {
      this.position += 1;
      const statements = this.parseStatementsUntil("}");
      this.expect("}", "'}'");
      return { kind: "Block", statements };
    }
    if (this.at("if")) return this.parseIf();
    if (this.at("while")) return this.parseWhile();
    if (this.current().type === "KEYWORD" && ["int", "float", "bool", "string"].includes(this.current().value)) {
      return this.parseDeclaration();
    }
    if (this.at("Console")) return this.parsePrint();
    if (this.current().type === "IDENTIFIER") return this.parseAssignment();
    const token = this.current();
    throw new CompilerError("Syntax Analysis", `Unexpected ${JSON.stringify(token.value)} at line ${token.line}, column ${token.column}; expected a declaration, assignment, block, if, while, or Console.WriteLine.`, token);
  }

  parseDeclaration() {
    const type = this.current().value;
    this.position += 1;
    const name = this.current();
    if (name.type !== "IDENTIFIER") this.expect("<identifier>", "variable name");
    this.position += 1;
    let initializer = null;
    if (this.match("=")) initializer = this.parseExpression();
    this.expect(";", "';'");
    return { kind: "Declaration", type, name: name.value, initializer };
  }

  parseAssignment() {
    const name = this.current().value;
    this.position += 1;
    this.expect("=", "'='");
    const value = this.parseExpression();
    this.expect(";", "';'");
    return { kind: "Assignment", name, value };
  }

  parsePrint() {
    this.expect("Console");
    this.expect(".");
    this.expect("WriteLine");
    this.expect("(");
    const value = this.parseExpression();
    this.expect(")");
    this.expect(";", "';'");
    return { kind: "Print", value };
  }

  parseIf() {
    this.expect("if");
    this.expect("(");
    const condition = this.parseExpression();
    this.expect(")");
    const consequent = this.parseStatement();
    const alternate = this.match("else") ? this.parseStatement() : null;
    return { kind: "If", condition, consequent, alternate };
  }

  parseWhile() {
    this.expect("while");
    this.expect("(");
    const condition = this.parseExpression();
    this.expect(")");
    return { kind: "While", condition, body: this.parseStatement() };
  }

  parseExpression(minimumPrecedence) {
    let left = this.parseUnary();
    const precedence = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
    while (Object.prototype.hasOwnProperty.call(precedence, this.current().value) && precedence[this.current().value] >= (minimumPrecedence || 0)) {
      const operator = this.current().value;
      const operatorPrecedence = precedence[operator];
      this.position += 1;
      const right = this.parseExpression(operatorPrecedence + 1);
      left = { kind: "Binary", operator, left, right };
    }
    return left;
  }

  parseUnary() {
    if (this.at("!") || this.at("-")) {
      const operator = this.current().value;
      this.position += 1;
      return { kind: "Unary", operator, operand: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const token = this.current();
    if (this.match("(")) {
      const expression = this.parseExpression(0);
      this.expect(")", "')'");
      return expression;
    }
    if (token.type === "INT" || token.type === "FLOAT") {
      this.position += 1;
      return { kind: "Literal", value: Number(token.value), type: token.type === "INT" ? "int" : "float" };
    }
    if (token.type === "STRING") {
      this.position += 1;
      return { kind: "Literal", value: token.value, type: "string" };
    }
    if (token.type === "VALUE" && (token.value === "true" || token.value === "false")) {
      this.position += 1;
      return { kind: "Literal", value: token.value === "true", type: "bool" };
    }
    if (token.type === "IDENTIFIER") {
      this.position += 1;
      return { kind: "Identifier", name: token.value };
    }
    throw new CompilerError("Syntax Analysis", `Expected an expression at line ${token.line}, column ${token.column}; found ${JSON.stringify(token.value)}.`, token);
  }
}

function parse(tokens) {
  // Keep the public phase function small: tokenization is supplied by the preceding phase.
  return new Parser(tokens).parse();
}

function semanticAnalysis(ast) {
  // The semantic pass tracks nested scopes, declaration state, and expression types.
  const scopes = [{ name: "global", values: new Map() }];
  const symbols = [];
  const log = [];
  let scopeCounter = 0;

  function currentScope() { return scopes[scopes.length - 1]; }
  function lookup(name) {
    for (let index = scopes.length - 1; index >= 0; index -= 1) {
      if (scopes[index].values.has(name)) return scopes[index].values.get(name);
    }
    return null;
  }
  function pushScope() {
    scopeCounter += 1;
    scopes.push({ name: `block ${scopeCounter}`, values: new Map() });
  }
  function popScope() { scopes.pop(); }
  function fail(message) { throw new CompilerError("Semantic Analysis", message); }
  function compatible(target, source) { return target === source || (target === "float" && source === "int"); }

  function expressionType(expression) {
    if (expression.kind === "Literal") return expression.type;
    if (expression.kind === "Identifier") {
      const symbol = lookup(expression.name);
      if (!symbol) fail(`Undeclared variable '${expression.name}'.`);
      if (!symbol.initialized) fail(`Variable '${expression.name}' may be used before it is initialized.`);
      return symbol.type;
    }
    if (expression.kind === "Unary") {
      const operandType = expressionType(expression.operand);
      if (expression.operator === "!" && operandType === "bool") return "bool";
      if (expression.operator === "-" && ["int", "float"].includes(operandType)) return operandType;
      fail(`Operator '${expression.operator}' cannot be applied to type '${operandType}'.`);
    }
    const leftType = expressionType(expression.left);
    const rightType = expressionType(expression.right);
    const operator = expression.operator;
    if (operator === "+" && (leftType === "string" || rightType === "string")) return "string";
    if (["+", "-", "*", "/", "%"].includes(operator)) {
      if (["int", "float"].includes(leftType) && ["int", "float"].includes(rightType)) {
        return leftType === "float" || rightType === "float" ? "float" : "int";
      }
      fail(`Operator '${operator}' requires numeric operands; received '${leftType}' and '${rightType}'.`);
    }
    if (["<", ">", "<=", ">="].includes(operator)) {
      if (["int", "float"].includes(leftType) && ["int", "float"].includes(rightType)) return "bool";
      fail(`Operator '${operator}' requires numeric operands; received '${leftType}' and '${rightType}'.`);
    }
    if (["==", "!="].includes(operator)) {
      if (leftType === rightType || (["int", "float"].includes(leftType) && ["int", "float"].includes(rightType))) return "bool";
      fail(`Cannot compare values of type '${leftType}' and '${rightType}' with '${operator}'.`);
    }
    if (["&&", "||"].includes(operator)) {
      if (leftType === "bool" && rightType === "bool") return "bool";
      fail(`Operator '${operator}' requires bool operands; received '${leftType}' and '${rightType}'.`);
    }
    fail(`Unsupported operator '${operator}'.`);
  }

  function analyzeStatement(statement) {
    if (statement.kind === "Block") {
      pushScope();
      statement.statements.forEach(analyzeStatement);
      popScope();
      return;
    }
    if (statement.kind === "Declaration") {
      const initializerType = statement.initializer ? expressionType(statement.initializer) : null;
      if (currentScope().values.has(statement.name)) fail(`Variable '${statement.name}' is redeclared in scope '${currentScope().name}'.`);
      if (initializerType && !compatible(statement.type, initializerType)) {
        fail(`Cannot assign '${initializerType}' to variable '${statement.name}' of type '${statement.type}'.`);
      }
      const symbol = { name: statement.name, type: statement.type, initialized: Boolean(statement.initializer), scope: currentScope().name };
      currentScope().values.set(statement.name, symbol);
      symbols.push(symbol);
      log.push(statement.initializer
        ? `Declared '${statement.name}' as ${statement.type}; initializer type ${initializerType} is compatible.`
        : `Declared '${statement.name}' as ${statement.type}; it is not initialized yet.`);
      return;
    }
    if (statement.kind === "Assignment") {
      const symbol = lookup(statement.name);
      if (!symbol) fail(`Undeclared variable '${statement.name}'.`);
      const valueType = expressionType(statement.value);
      if (!compatible(symbol.type, valueType)) fail(`Cannot assign '${valueType}' to variable '${statement.name}' of type '${symbol.type}'.`);
      symbol.initialized = true;
      log.push(`Assignment to '${statement.name}' is type-compatible (${valueType} → ${symbol.type}).`);
      return;
    }
    if (statement.kind === "Print") {
      expressionType(statement.value);
      log.push("Console.WriteLine expression is valid.");
      return;
    }
    if (statement.kind === "If" || statement.kind === "While") {
      const conditionType = expressionType(statement.condition);
      if (conditionType !== "bool") fail(`${statement.kind === "If" ? "if" : "while"} condition must be bool; received '${conditionType}'.`);
      log.push(`${statement.kind === "If" ? "if" : "while"} condition is bool.`);
      if (statement.kind === "If") {
        analyzeStatement(statement.consequent);
        if (statement.alternate) analyzeStatement(statement.alternate);
      } else {
        analyzeStatement(statement.body);
      }
      return;
    }
    fail(`Unsupported statement '${statement.kind}'.`);
  }

  ast.statements.forEach(analyzeStatement);
  return { symbols, log };
}

function generateIR(ast) {
  // The IR pass lowers expressions into temporaries and control flow into explicit labels.
  let temporaryCounter = 0;
  let labelCounter = 0;
  const instructions = [];
  const temporary = () => ({ kind: "temp", name: `t${++temporaryCounter}` });
  const label = () => `L${++labelCounter}`;

  function lowerExpression(expression) {
    if (expression.kind === "Literal") return { kind: "literal", value: expression.value, type: expression.type };
    if (expression.kind === "Identifier") return { kind: "name", name: expression.name };
    if (expression.kind === "Unary") {
      const operand = lowerExpression(expression.operand);
      const result = temporary();
      instructions.push({ kind: "assign", target: result.name, expression: { kind: "unary", operator: expression.operator, operand } });
      return result;
    }
    const left = lowerExpression(expression.left);
    const right = lowerExpression(expression.right);
    const result = temporary();
    instructions.push({ kind: "assign", target: result.name, expression: { kind: "binary", operator: expression.operator, left, right } });
    return result;
  }

  function lowerStatement(statement) {
    if (statement.kind === "Block") {
      statement.statements.forEach(lowerStatement);
      return;
    }
    if (statement.kind === "Declaration") {
      if (statement.initializer) instructions.push({ kind: "assign", target: statement.name, expression: { kind: "value", value: lowerExpression(statement.initializer) } });
      return;
    }
    if (statement.kind === "Assignment") {
      instructions.push({ kind: "assign", target: statement.name, expression: { kind: "value", value: lowerExpression(statement.value) } });
      return;
    }
    if (statement.kind === "Print") {
      instructions.push({ kind: "print", value: lowerExpression(statement.value) });
      return;
    }
    if (statement.kind === "If") {
      const condition = lowerExpression(statement.condition);
      const otherwise = label();
      const done = statement.alternate ? label() : null;
      instructions.push({ kind: "branchFalse", condition, label: otherwise });
      lowerStatement(statement.consequent);
      if (statement.alternate) {
        instructions.push({ kind: "goto", label: done });
        instructions.push({ kind: "label", label: otherwise });
        lowerStatement(statement.alternate);
        instructions.push({ kind: "label", label: done });
      } else {
        instructions.push({ kind: "label", label: otherwise });
      }
      return;
    }
    if (statement.kind === "While") {
      const start = label();
      const done = label();
      instructions.push({ kind: "label", label: start });
      const condition = lowerExpression(statement.condition);
      instructions.push({ kind: "branchFalse", condition, label: done });
      lowerStatement(statement.body);
      instructions.push({ kind: "goto", label: start });
      instructions.push({ kind: "label", label: done });
    }
  }

  ast.statements.forEach(lowerStatement);
  instructions.push({ kind: "halt" });
  return instructions;
}

function literalText(literal) {
  if (literal.type === "string") return JSON.stringify(literal.value);
  return String(literal.value);
}

function operandText(operand) {
  if (operand.kind === "literal") return literalText(operand);
  return operand.name;
}

function expressionText(expression) {
  if (expression.kind === "value") return operandText(expression.value);
  if (expression.kind === "unary") return `${expression.operator}${operandText(expression.operand)}`;
  return `${operandText(expression.left)} ${expression.operator} ${operandText(expression.right)}`;
}

function instructionText(instruction) {
  if (instruction.kind === "assign") return `${instruction.target} = ${expressionText(instruction.expression)}`;
  if (instruction.kind === "branchFalse") return `ifFalse ${operandText(instruction.condition)} goto ${instruction.label}`;
  if (instruction.kind === "goto") return `goto ${instruction.label}`;
  if (instruction.kind === "label") return `${instruction.label}:`;
  if (instruction.kind === "print") return `print ${operandText(instruction.value)}`;
  return "halt";
}

function formatIR(instructions) {
  return instructions.map(instructionText).join("\n");
}

function optimize(instructions) {
  // This optimizer folds constant expressions, substitutes known temporary constants, then removes dead temporaries.
  const optimizations = [];
  const constants = new Map();
  const optimized = [];

  function resolve(operand) {
    if (operand.kind === "temp" && constants.has(operand.name)) return constants.get(operand.name);
    return operand;
  }

  function evaluate(expression) {
    const left = expression.left ? resolve(expression.left) : null;
    const right = expression.right ? resolve(expression.right) : null;
    const operand = expression.operand ? resolve(expression.operand) : null;
    if (expression.kind === "value") return { kind: "value", value: resolve(expression.value) };
    if (expression.kind === "unary" && operand.kind === "literal") {
      if (expression.operator === "-" && ["int", "float"].includes(operand.type)) return { kind: "value", value: { kind: "literal", value: -operand.value, type: operand.type } };
      if (expression.operator === "!" && operand.type === "bool") return { kind: "value", value: { kind: "literal", value: !operand.value, type: "bool" } };
    }
    if (expression.kind === "binary" && left.kind === "literal" && right.kind === "literal") {
      const a = left.value;
      const b = right.value;
      let result;
      switch (expression.operator) {
        case "+": result = left.type === "string" || right.type === "string" ? { value: String(a) + String(b), type: "string" } : { value: a + b, type: left.type === "float" || right.type === "float" ? "float" : "int" }; break;
        case "-": result = { value: a - b, type: left.type === "float" || right.type === "float" ? "float" : "int" }; break;
        case "*": result = { value: a * b, type: left.type === "float" || right.type === "float" ? "float" : "int" }; break;
        case "/":
          if (b !== 0) {
            const type = left.type === "float" || right.type === "float" ? "float" : "int";
            result = { value: type === "int" ? Math.trunc(a / b) : a / b, type };
          }
          break;
        case "%": if (b !== 0) result = { value: a % b, type: left.type === "float" || right.type === "float" ? "float" : "int" }; break;
        case "==": result = { value: a === b, type: "bool" }; break;
        case "!=": result = { value: a !== b, type: "bool" }; break;
        case "<": result = { value: a < b, type: "bool" }; break;
        case ">": result = { value: a > b, type: "bool" }; break;
        case "<=": result = { value: a <= b, type: "bool" }; break;
        case ">=": result = { value: a >= b, type: "bool" }; break;
        case "&&": result = { value: a && b, type: "bool" }; break;
        case "||": result = { value: a || b, type: "bool" }; break;
      }
      if (result) return { kind: "value", value: { kind: "literal", value: result.value, type: result.type } };
    }
    if (expression.kind === "unary") return { kind: "expression", expression: { ...expression, operand } };
    return { kind: "expression", expression: { ...expression, left, right } };
  }

  for (const instruction of instructions) {
    const next = { ...instruction };
    if (instruction.kind === "assign") {
      const outcome = evaluate(instruction.expression);
      next.expression = outcome.kind === "value" ? { kind: "value", value: outcome.value } : outcome.expression;
      if (outcome.kind === "value" && instruction.target.startsWith("t")) {
        if (instruction.expression.kind !== "value" || instruction.expression.value.kind === "temp") {
          optimizations.push(`Constant folded ${instruction.target} to ${literalText(outcome.value)}.`);
        }
        constants.set(instruction.target, outcome.value);
      } else if (instruction.target.startsWith("t")) {
        constants.delete(instruction.target);
      }
    } else if (instruction.kind === "branchFalse" || instruction.kind === "print") {
      const property = instruction.kind === "print" ? "value" : "condition";
      next[property] = resolve(instruction[property]);
    }
    optimized.push(next);
  }

  const liveTemporaries = new Set();
  const kept = [];
  for (let index = optimized.length - 1; index >= 0; index -= 1) {
    const instruction = optimized[index];
    if (instruction.kind === "assign" && instruction.target.startsWith("t")) {
      if (!liveTemporaries.has(instruction.target)) {
        optimizations.push(`Removed dead temporary ${instruction.target}.`);
        continue;
      }
      liveTemporaries.delete(instruction.target);
      markExpressionUses(instruction.expression, liveTemporaries);
    } else {
      if (instruction.kind === "assign") markExpressionUses(instruction.expression, liveTemporaries);
      if (instruction.kind === "branchFalse") markOperandUse(instruction.condition, liveTemporaries);
      if (instruction.kind === "print") markOperandUse(instruction.value, liveTemporaries);
    }
    kept.push(instruction);
  }
  kept.reverse();
  return { instructions: kept, optimizations };
}

function markOperandUse(operand, live) {
  if (operand && operand.kind === "temp") live.add(operand.name);
}

function markExpressionUses(expression, live) {
  if (expression.kind === "value") markOperandUse(expression.value, live);
  if (expression.kind === "unary") markOperandUse(expression.operand, live);
  if (expression.kind === "binary") {
    markOperandUse(expression.left, live);
    markOperandUse(expression.right, live);
  }
}

function generateCode(instructions) {
  // The final pass maps TAC operations to a compact, educational register-based instruction set.
  const output = [];
  function moveToR1(operand) { output.push(`  MOV R1, ${operandText(operand)}`); }

  for (const instruction of instructions) {
    if (instruction.kind === "label") {
      output.push(`${instruction.label}:`);
    } else if (instruction.kind === "goto") {
      output.push(`  JMP ${instruction.label}`);
    } else if (instruction.kind === "branchFalse") {
      output.push(`  CMP ${operandText(instruction.condition)}, 0`);
      output.push(`  JE ${instruction.label}`);
    } else if (instruction.kind === "print") {
      output.push(`  PUSH ${operandText(instruction.value)}`);
      output.push("  CALL Console.WriteLine");
    } else if (instruction.kind === "halt") {
      output.push("  HLT");
    } else if (instruction.kind === "assign") {
      const expression = instruction.expression;
      if (expression.kind === "value") {
        moveToR1(expression.value);
      } else if (expression.kind === "unary") {
        moveToR1(expression.operand);
        if (expression.operator === "-") output.push("  MUL R1, -1");
        else output.push("  CMP R1, 0  ; logical not");
      } else {
        moveToR1(expression.left);
        const operation = { "+": "ADD", "-": "SUB", "*": "MUL", "/": "DIV", "%": "DIV" }[expression.operator];
        if (operation) {
          output.push(`  ${operation} R1, ${operandText(expression.right)}`);
        } else {
          output.push(`  CMP R1, ${operandText(expression.right)}  ; ${expression.operator}`);
        }
      }
      output.push(`  MOV ${instruction.target}, R1`);
    }
  }
  return output.join("\n");
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function astLines(node, prefix, isLast, isRoot) {
  const label = astLabel(node);
  const lines = [];
  if (isRoot) lines.push(label);
  else lines.push(`${prefix}${isLast ? "└── " : "├── "}${label}`);
  const children = astChildren(node);
  children.forEach((child, index) => {
    const childPrefix = isRoot ? "" : `${prefix}${isLast ? "    " : "│   "}`;
    lines.push(...astLines(child, childPrefix, index === children.length - 1, false));
  });
  return lines;
}

function astLabel(node) {
  switch (node.kind) {
    case "Program": return "Program";
    case "Block": return "Block";
    case "Declaration": return `Declaration (${node.type} ${node.name})`;
    case "Assignment": return `Assignment (${node.name})`;
    case "Print": return "Console.WriteLine";
    case "If": return "If";
    case "While": return "While";
    case "Literal": return `Literal (${node.type}: ${JSON.stringify(node.value)})`;
    case "Identifier": return `Identifier (${node.name})`;
    case "Unary": return `Unary (${node.operator})`;
    case "Binary": return `Binary (${node.operator})`;
    default: return node.kind;
  }
}

function astChildren(node) {
  if (node.kind === "Program" || node.kind === "Block") return node.statements;
  if (node.kind === "Declaration") return node.initializer ? [node.initializer] : [];
  if (node.kind === "Assignment") return [node.value];
  if (node.kind === "Print") return [node.value];
  if (node.kind === "If") return [node.condition, node.consequent, ...(node.alternate ? [node.alternate] : [])];
  if (node.kind === "While") return [node.condition, node.body];
  if (node.kind === "Unary") return [node.operand];
  if (node.kind === "Binary") return [node.left, node.right];
  return [];
}

function renderTokenTable(tokens) {
  const rows = tokens.filter(token => token.type !== "EOF").map(token =>
    `<tr><td class="token-type">${escapeHTML(token.type)}</td><td class="token-value mono">${escapeHTML(token.value)}</td><td>${token.line}:${token.column}</td></tr>`
  ).join("");
  return `<p class="count-note">Token count: ${tokens.length - 1}</p><table><thead><tr><th>TYPE</th><th>VALUE</th><th>POSITION</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderSymbols(symbols) {
  if (!symbols.length) return `<p class="empty-optimizations">No variables declared.</p>`;
  const rows = symbols.map(symbol =>
    `<tr><td class="mono">${escapeHTML(symbol.name)}</td><td>${escapeHTML(symbol.type)}</td><td>${symbol.initialized ? "Yes" : "No"}</td><td>${escapeHTML(symbol.scope)}</td></tr>`
  ).join("");
  return `<table><thead><tr><th>NAME</th><th>TYPE</th><th>INITIALIZED</th><th>SCOPE</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderError(error) {
  const location = error.line ? ` (line ${error.line}, column ${error.column})` : "";
  document.getElementById("output").innerHTML = `<p class="error-box"><strong>${escapeHTML(error.phase || "Compiler")} error${location}:</strong> ${escapeHTML(error.message)}</p>`;
  document.getElementById("output-status").innerHTML = `<span class="output-status-error">● ${escapeHTML(error.phase || "Compiler")} error</span>`;
}

function compilePhase(phase) {
  document.querySelectorAll(".phase-button").forEach(button => {
    const active = button.dataset.phase === phase;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.getElementById("output-title").textContent = phaseNames[phase];
  document.getElementById("phase-chip").textContent = `PHASE 0${Object.keys(phaseNames).indexOf(phase) + 1}`;
  const output = document.getElementById("output");
  output.classList.remove("output-error");

  try {
    const tokens = lex(sourceEditor.value);
    if (phase === "lexical") {
      output.innerHTML = renderTokenTable(tokens);
      document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>${tokens.length - 1} tokens</span>`;
      return;
    }
    const ast = parse(tokens);
    if (phase === "syntax") {
      output.innerHTML = `<pre class="tree">${escapeHTML(astLines(ast, "", true, true).join("\n"))}</pre>`;
      document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>Syntax tree built</span>`;
      return;
    }

    const semantic = semanticAnalysis(ast);
    if (phase === "semantic") {
      output.innerHTML = `<ul class="log-list">${semantic.log.map(entry => `<li>${escapeHTML(entry)}</li>`).join("")}</ul>`;
      document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>${semantic.log.length} checks passed</span>`;
      return;
    }
    if (phase === "symbols") {
      output.innerHTML = renderSymbols(semantic.symbols);
      document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>${semantic.symbols.length} symbols</span>`;
      return;
    }

    const ir = generateIR(ast);
    if (phase === "intermediate") {
      output.innerHTML = `<pre class="code-output">${escapeHTML(formatIR(ir))}</pre>`;
      document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>${ir.length} instructions</span>`;
      return;
    }
    const result = optimize(ir);
    if (phase === "optimization") {
      const details = result.optimizations.length
        ? `<ul class="optimization-list">${result.optimizations.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul>`
        : `<p class="empty-optimizations">No optimizations were applicable.</p>`;
      output.innerHTML = `${details}<p class="subheading">Optimized three-address code</p><pre class="code-output">${escapeHTML(formatIR(result.instructions))}</pre>`;
      document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>${result.optimizations.length} optimizations</span>`;
      return;
    }
    const assembly = generateCode(result.instructions);
    output.innerHTML = `<pre class="code-output">${escapeHTML(assembly)}</pre>`;
    document.getElementById("output-status").innerHTML = `<span><span class="status-dot"></span>Code generated</span>`;
  } catch (error) {
    if (error instanceof CompilerError) {
      renderError(error);
      return;
    }
    renderError(new CompilerError("Compiler", error.message || "An unexpected error occurred."));
  }
}

sourceEditor.value = sampleProgram;
document.querySelectorAll(".phase-button").forEach(button => {
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => compilePhase(button.dataset.phase));
});

document.getElementById("theme-toggle").addEventListener("click", () => {
  const dark = document.body.dataset.theme !== "dark";
  document.body.dataset.theme = dark ? "dark" : "light";
  document.getElementById("theme-label").textContent = dark ? "Light mode" : "Dark mode";
});
