import Darwin
import CryptoKit
import Foundation
import LocalAuthentication
import Security

private let brokerProtocol = "continuum.secret-channel.v2"
private let requestByteLimit = 32 * 1024
private let responseByteLimit = 1024 * 1024
private let upstreamResponseByteLimit = 960 * 1024
private let requestTimeout: TimeInterval = 20
private let clientRequestTimeoutMilliseconds: Int32 = 5_000
private let rateLimitPerMinute = 30
private let concurrentLimit = 4
private let clientReadLimit = 32
private let sanitizationDepthLimit = 128
private let sanitizationNodeLimit = 65_536
private let allowedActions: Set<String> = [
    "channel.status",
    "channel.call",
    "channel.execute",
]
private let legacyExecutionAuthorizationProtocol = "continuum.minds-broker-execution.v1"
private let durableExecutionAuthorizationProtocol = "continuum.minds-broker-execution.v2"
private let maximumExecutionApprovalSeconds: TimeInterval = 10 * 60
private let maximumFutureClockSkewSeconds: TimeInterval = 60
private let maximumMessageUTF8Bytes = 24 * 1024
private let executionClaimLedgerByteLimit = 64 * 1024 * 1024
private let maximumOwnerPresenceWaitSeconds: TimeInterval = 120

private enum HTTPMethod: String {
    case get = "GET"
    case post = "POST"
}

private enum OperationEffect: String {
    case readOnly = "read_only"
    case metered = "metered"
    case stateChanging = "state_changing"
}

private enum AuthorizationStyle {
    case header(name: String, prefix: String)
}

private struct OperationDefinition {
    let id: String
    let method: HTTPMethod
    let effect: OperationEffect
}

private struct ProviderDefinition {
    let id: String
    let title: String
    let keychainService: String
    let origin: String
    let pathPrefix: String
    let authorization: AuthorizationStyle
    let environmentAliases: [String]
    let operations: [String: OperationDefinition]
}

private struct ResolvedCall {
    let provider: ProviderDefinition
    let operation: OperationDefinition
    let arguments: [String: Any]
    let executionAuthorization: ValidatedExecutionAuthorization?
}

private struct ValidatedExecutionAuthorization {
    let protocolVersion: String
    let actionId: String?
    let preparationId: String?
    let interactionId: String
    let workspaceId: String
    let task: String
    let requestSha256: String
    let egressPayloadSha256: String
    let argumentsSha256: String
    let approvedBy: String
    let approvedAt: String
    let expiresAt: String
}

private enum PreparedTarget {
    case mindsList
    case url(URL)
}

private struct PreparedCall {
    let call: ResolvedCall
    let target: PreparedTarget
    let body: [String: Any]?
}

private let mindsOperations = [
    OperationDefinition(id: "list", method: .get, effect: .readOnly),
    OperationDefinition(id: "get", method: .get, effect: .readOnly),
    OperationDefinition(id: "balance", method: .get, effect: .readOnly),
    OperationDefinition(id: "usage", method: .get, effect: .readOnly),
    OperationDefinition(id: "history", method: .get, effect: .readOnly),
    OperationDefinition(id: "conversation.get", method: .get, effect: .readOnly),
    OperationDefinition(id: "conversation.create", method: .post, effect: .stateChanging),
    OperationDefinition(id: "message.send", method: .post, effect: .metered),
]

private let providerList = [
    ProviderDefinition(
        id: "minds",
        title: "Animoca Minds Builder API",
        keychainService: "MINDS_BUILDER_API_KEY",
        origin: "https://api.build.hellominds.ai",
        pathPrefix: "/v1/",
        authorization: .header(name: "X-Api-Key", prefix: ""),
        environmentAliases: ["MINDS_BUILDER_API_KEY"],
        operations: Dictionary(uniqueKeysWithValues: mindsOperations.map { ($0.id, $0) })
    ),
]

private let providers = Dictionary(uniqueKeysWithValues: providerList.map { ($0.id, $0) })

private enum BrokerError: Error {
    case blocked(String)
    case failed(String)
}

private struct ParsedRequest {
    let requestId: String
    let action: String
    let parameters: [String: Any]
}

private struct BoundedResponseSnapshot {
    let status: Int?
    let data: Data
    let failureCode: String?
}

private final class BoundedResponseDelegate: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let byteLimit: Int
    private let lock = NSLock()
    private let completed = DispatchSemaphore(value: 0)
    private var responseStatus: Int?
    private var responseData = Data()
    private var failureCode: String?

    init(byteLimit: Int) {
        self.byteLimit = byteLimit
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let response = response as? HTTPURLResponse else {
            lock.lock()
            failureCode = "UPSTREAM_NETWORK_ERROR"
            lock.unlock()
            completionHandler(.cancel)
            return
        }
        lock.lock()
        responseStatus = response.statusCode
        if response.expectedContentLength > Int64(byteLimit) {
            failureCode = "UPSTREAM_RESPONSE_TOO_LARGE"
        }
        let shouldCancel = failureCode != nil
        lock.unlock()
        completionHandler(shouldCancel ? .cancel : .allow)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive data: Data
    ) {
        lock.lock()
        if failureCode == nil {
            if data.count > byteLimit - responseData.count {
                failureCode = "UPSTREAM_RESPONSE_TOO_LARGE"
                responseData.removeAll(keepingCapacity: false)
            } else {
                responseData.append(data)
            }
        }
        let shouldCancel = failureCode != nil
        lock.unlock()
        if shouldCancel { dataTask.cancel() }
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: Error?
    ) {
        lock.lock()
        if error != nil, failureCode == nil {
            failureCode = "UPSTREAM_NETWORK_ERROR"
        }
        lock.unlock()
        completed.signal()
    }

    func wait(timeout: DispatchTime) -> DispatchTimeoutResult {
        completed.wait(timeout: timeout)
    }

    func snapshot() -> BoundedResponseSnapshot {
        lock.lock()
        defer { lock.unlock() }
        return BoundedResponseSnapshot(
            status: responseStatus,
            data: responseData,
            failureCode: failureCode
        )
    }
}

private final class SlidingWindowRateLimiter: @unchecked Sendable {
    private let lock = NSLock()
    private var acceptedAt: [Date] = []

    func accept(now: Date = Date()) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let cutoff = now.addingTimeInterval(-60)
        acceptedAt.removeAll { $0 < cutoff }
        guard acceptedAt.count < rateLimitPerMinute else { return false }
        acceptedAt.append(now)
        return true
    }
}

private let sensitiveField = try! NSRegularExpression(
    pattern: "(?:authorization|api[_-]?key|token|secret|password|cookie|credential)",
    options: [.caseInsensitive]
)
// Anchored to the base64url JSON-header prefix every real JWT starts with
// ("eyJ" = "{\""). The earlier three-dotted-segments shape also matched plain
// dotted identifiers (e.g. Trust Lens evidence ids) and corrupted faithfully
// returned history content, breaking request-hash attribution and history
// recovery. Exact-Key removal stays the primary guarantee; this heuristic
// only has to catch token-shaped strings. Mirrors channel.ts `jwtLike`.
private let jwtLike = try! NSRegularExpression(
    pattern: "\\beyJ[A-Za-z0-9_-]{7,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b"
)

private func matches(_ expression: NSRegularExpression, _ value: String) -> Bool {
    let range = NSRange(value.startIndex..<value.endIndex, in: value)
    return expression.firstMatch(in: value, range: range) != nil
}

private func redactString(_ value: String, exactSecret: String) -> String {
    var redacted = value.replacingOccurrences(of: exactSecret, with: "[REDACTED_CREDENTIAL]")
    let range = NSRange(redacted.startIndex..<redacted.endIndex, in: redacted)
    redacted = jwtLike.stringByReplacingMatches(
        in: redacted,
        range: range,
        withTemplate: "[REDACTED_CREDENTIAL]"
    )
    return redacted
}

private final class SanitizationBudget {
    var nodes = 0
}

private func sanitizeValue(
    _ value: Any,
    exactSecret: String,
    depth: Int,
    budget: SanitizationBudget
) throws -> Any {
    budget.nodes += 1
    guard depth <= sanitizationDepthLimit, budget.nodes <= sanitizationNodeLimit else {
        throw BrokerError.failed("UPSTREAM_RESPONSE_TOO_COMPLEX")
    }
    if let text = value as? String {
        return redactString(text, exactSecret: exactSecret)
    }
    if let array = value as? [Any] {
        return try array.map {
            try sanitizeValue(
                $0,
                exactSecret: exactSecret,
                depth: depth + 1,
                budget: budget
            )
        }
    }
    if let dictionary = value as? [String: Any] {
        var output: [String: Any] = [:]
        for (key, entry) in dictionary {
            let safeKey = redactString(key, exactSecret: exactSecret)
            output[safeKey] = matches(sensitiveField, key)
                ? "[REDACTED_CREDENTIAL_FIELD]"
                : try sanitizeValue(
                    entry,
                    exactSecret: exactSecret,
                    depth: depth + 1,
                    budget: budget
                )
        }
        return output
    }
    return value
}

private func sanitize(_ value: Any, exactSecret: String) throws -> Any {
    try sanitizeValue(
        value,
        exactSecret: exactSecret,
        depth: 0,
        budget: SanitizationBudget()
    )
}

private func accountName() -> String {
    NSUserName()
}

private func withKey<T>(service: String, _ body: (String) throws -> T) throws -> T {
    let account = accountName()
    var passwordLength: UInt32 = 0
    var passwordData: UnsafeMutableRawPointer?
    var item: SecKeychainItem?
    let status = service.withCString { servicePointer in
        account.withCString { accountPointer in
            SecKeychainFindGenericPassword(
                nil,
                UInt32(strlen(servicePointer)),
                servicePointer,
                UInt32(strlen(accountPointer)),
                accountPointer,
                &passwordLength,
                &passwordData,
                &item
            )
        }
    }
    guard status == errSecSuccess, let passwordData else {
        throw BrokerError.failed("CREDENTIAL_UNAVAILABLE")
    }
    defer {
        if passwordLength > 0 {
            memset_s(passwordData, Int(passwordLength), 0, Int(passwordLength))
        }
        SecKeychainItemFreeContent(nil, passwordData)
    }
    guard passwordLength > 0 else {
        throw BrokerError.failed("CREDENTIAL_EMPTY")
    }
    let bytes = Data(bytes: passwordData, count: Int(passwordLength))
    guard let secret = String(data: bytes, encoding: .utf8), !secret.isEmpty else {
        throw BrokerError.failed("CREDENTIAL_ENCODING")
    }
    return try body(secret)
}

private func base64URLDecode(_ value: String) -> Data? {
    var base64 = value.replacingOccurrences(of: "-", with: "+")
        .replacingOccurrences(of: "_", with: "/")
    let remainder = base64.count % 4
    if remainder > 0 {
        base64 += String(repeating: "=", count: 4 - remainder)
    }
    return Data(base64Encoded: base64)
}

private func humanId(from secret: String) throws -> String {
    let parts = secret.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 3, let payload = base64URLDecode(String(parts[1])) else {
        throw BrokerError.failed("CREDENTIAL_IDENTITY_UNAVAILABLE")
    }
    guard
        let json = try? JSONSerialization.jsonObject(with: payload),
        let dictionary = json as? [String: Any],
        let value = dictionary["humanId"] as? String,
        !value.isEmpty
    else {
        throw BrokerError.failed("CREDENTIAL_IDENTITY_UNAVAILABLE")
    }
    return value
}

private func exactKeys(_ dictionary: [String: Any], _ expected: Set<String>) -> Bool {
    Set(dictionary.keys) == expected
}

private func onlyKeys(
    _ dictionary: [String: Any],
    allowed: Set<String>,
    required: Set<String>
) -> Bool {
    let keys = Set(dictionary.keys)
    return required.isSubset(of: keys) && keys.isSubset(of: allowed)
}

private func validIdentifier(_ value: Any?) -> String? {
    validOpaque(value, maximum: 64, pattern: "^[a-z][a-z0-9._-]*$")
}

private func validUUID(_ value: Any?) -> String? {
    guard let value = value as? String, value.count <= 64, UUID(uuidString: value) != nil else {
        return nil
    }
    return value
}

private func validOpaque(
    _ value: Any?,
    minimum: Int = 1,
    maximum: Int,
    pattern: String = "^[A-Za-z0-9._:-]+$"
) -> String? {
    guard let value = value as? String, value.count >= minimum, value.count <= maximum else {
        return nil
    }
    guard value.range(of: pattern, options: .regularExpression) != nil else { return nil }
    return value
}

private func validISO8601(_ value: Any?) -> String? {
    guard let value = value as? String, value.count <= 64 else { return nil }
    return ISO8601DateFormatter().date(from: value) == nil ? nil : value
}

private func validContinuumAlias(_ value: Any?) -> String? {
    validOpaque(
        value,
        maximum: 96,
        pattern: "^ctm-[0-9a-f]{20}-(capture|conversation|creation|explanation|followup|probe)$"
    )
}

private func validPrefixedUUID(_ value: Any?, prefix: String) -> String? {
    guard let value = value as? String, value.hasPrefix(prefix) else { return nil }
    let suffix = String(value.dropFirst(prefix.count))
    return UUID(uuidString: suffix) == nil ? nil : value
}

private func validSha256(_ value: Any?) -> String? {
    validOpaque(value, minimum: 71, maximum: 71, pattern: "^sha256:[0-9a-f]{64}$")
}

private func canonicalArgumentsSha256(_ arguments: [String: Any]) throws -> String {
    guard JSONSerialization.isValidJSONObject(arguments) else {
        throw BrokerError.blocked("INVALID_EXECUTION_ARGUMENTS")
    }
    let data = try JSONSerialization.data(
        withJSONObject: arguments,
        options: [.sortedKeys, .withoutEscapingSlashes]
    )
    let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    return "sha256:\(digest)"
}

private func sha256UTF8(_ value: String) -> String {
    let digest = SHA256.hash(data: Data(value.utf8))
        .map { String(format: "%02x", $0) }
        .joined()
    return "sha256:\(digest)"
}

private final class OwnerPresenceResult: @unchecked Sendable {
    private let lock = NSLock()
    private var accepted = false

    func finish(_ value: Bool) {
        lock.lock()
        accepted = value
        lock.unlock()
    }

    func value() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return accepted
    }
}

/**
 A 0600 Unix socket separates macOS users, but it cannot distinguish the
 Continuum API from another process running as the same user. Every external
 effect therefore needs an OS-mediated owner-presence check inside the only
 process that can read the Key. The prompt binds the durable Action and a
 short request fingerprint so a shape-valid object fabricated by a same-UID
 caller cannot silently become a message or conversation write.
 */
private func requireOwnerPresence(
    _ authorization: ValidatedExecutionAuthorization,
    operationId: String
) throws {
    guard
        authorization.protocolVersion == durableExecutionAuthorizationProtocol,
        let actionId = authorization.actionId,
        authorization.preparationId != nil
    else {
        throw BrokerError.blocked("DURABLE_EXECUTION_AUTHORIZATION_REQUIRED")
    }
    let context = LAContext()
    context.localizedCancelTitle = "Cancel"
    var availabilityError: NSError?
    guard context.canEvaluatePolicy(
        .deviceOwnerAuthentication,
        error: &availabilityError
    ) else {
        throw BrokerError.blocked("BROKER_USER_PRESENCE_UNAVAILABLE")
    }
    let requestFingerprint = String(
        authorization.requestSha256.dropFirst("sha256:".count).prefix(12)
    )
    let actionSuffix = String(actionId.suffix(12))
    let reason = "Continuum \(operationId) for Action \(actionSuffix); request fingerprint \(requestFingerprint). Match this with the confirmation screen."
    let completed = DispatchSemaphore(value: 0)
    let result = OwnerPresenceResult()
    context.evaluatePolicy(
        .deviceOwnerAuthentication,
        localizedReason: reason
    ) { accepted, _ in
        result.finish(accepted)
        completed.signal()
    }
    guard completed.wait(
        timeout: .now() + maximumOwnerPresenceWaitSeconds
    ) == .success else {
        context.invalidate()
        throw BrokerError.blocked("BROKER_USER_PRESENCE_TIMEOUT")
    }
    guard result.value() else {
        throw BrokerError.blocked("BROKER_USER_PRESENCE_DENIED")
    }
}

/**
 A consumed Action ID is written and fsynced before any credential read or
 network request. Burning the token first intentionally prefers a recoverable
 "possibly not sent" task over a second non-idempotent paid POST after a
 process crash. The ledger contains identities and digests only, never message
 text or credentials.
 */
private final class ExecutionClaimLedger: @unchecked Sendable {
    private let path: String
    private let lock = NSLock()

    init(runtimeDirectory: String) throws {
        self.path = (runtimeDirectory as NSString)
            .appendingPathComponent("execution-claims.v1.jsonl")
        try withLockedFile { _, _ in }
    }

    private func withLockedFile<T>(
        _ body: (Int32, Data) throws -> T
    ) throws -> T {
        lock.lock()
        defer { lock.unlock() }
        let descriptor = Darwin.open(
            path,
            O_RDWR | O_CREAT | O_APPEND | O_NOFOLLOW | O_CLOEXEC,
            mode_t(0o600)
        )
        guard descriptor >= 0 else {
            throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_OPEN_FAILED")
        }
        defer { Darwin.close(descriptor) }
        guard flock(descriptor, LOCK_EX) == 0 else {
            throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_LOCK_FAILED")
        }
        defer { _ = flock(descriptor, LOCK_UN) }

        var info = stat()
        guard
            fstat(descriptor, &info) == 0,
            (info.st_mode & S_IFMT) == S_IFREG,
            info.st_uid == getuid(),
            info.st_nlink == 1,
            (info.st_mode & 0o077) == 0,
            info.st_size >= 0,
            info.st_size <= executionClaimLedgerByteLimit
        else {
            throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_UNTRUSTED")
        }
        guard lseek(descriptor, 0, SEEK_SET) >= 0 else {
            throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_READ_FAILED")
        }
        var existing = Data()
        existing.reserveCapacity(Int(info.st_size))
        var buffer = [UInt8](repeating: 0, count: 16 * 1024)
        while true {
            let bufferCapacity = buffer.count
            let count = buffer.withUnsafeMutableBytes { rawBuffer in
                Darwin.read(descriptor, rawBuffer.baseAddress, bufferCapacity)
            }
            if count == 0 { break }
            if count < 0 {
                if errno == EINTR { continue }
                throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_READ_FAILED")
            }
            guard existing.count <= executionClaimLedgerByteLimit - Int(count) else {
                throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_TOO_LARGE")
            }
            existing.append(contentsOf: buffer.prefix(Int(count)))
        }
        if !existing.isEmpty, existing.last != 0x0A {
            throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_CORRUPT")
        }
        return try body(descriptor, existing)
    }

    func claimBeforeExternalEffect(
        _ authorization: ValidatedExecutionAuthorization,
        claimedAt: Date = Date()
    ) throws {
        guard
            authorization.protocolVersion == durableExecutionAuthorizationProtocol,
            let actionId = authorization.actionId,
            let preparationId = authorization.preparationId
        else {
            throw BrokerError.blocked("DURABLE_EXECUTION_AUTHORIZATION_REQUIRED")
        }
        try withLockedFile { descriptor, existing in
            var seen = Set<String>()
            for rawLine in existing.split(separator: 0x0A) {
                let line = Data(rawLine)
                guard
                    let value = try? JSONSerialization.jsonObject(with: line),
                    let record = value as? [String: Any],
                    exactKeys(
                        record,
                        [
                            "protocol", "actionId", "preparationId",
                            "interactionId", "requestSha256",
                            "argumentsSha256", "claimedAt",
                        ]
                    ),
                    record["protocol"] as? String
                        == "continuum.minds-broker-execution-claim.v1",
                    let priorActionId = validPrefixedUUID(
                        record["actionId"],
                        prefix: "acn_"
                    ),
                    validPrefixedUUID(
                        record["preparationId"],
                        prefix: "mtp_"
                    ) != nil,
                    validPrefixedUUID(
                        record["interactionId"],
                        prefix: "min_"
                    ) != nil,
                    validSha256(record["requestSha256"]) != nil,
                    validSha256(record["argumentsSha256"]) != nil,
                    parseApprovalTimestamp(record["claimedAt"]) != nil,
                    seen.insert(priorActionId).inserted
                else {
                    throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_CORRUPT")
                }
                if priorActionId == actionId {
                    throw BrokerError.blocked(
                        "BROKER_EXECUTION_AUTHORIZATION_REPLAY"
                    )
                }
            }
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [
                .withInternetDateTime,
                .withFractionalSeconds,
            ]
            let claim: [String: Any] = [
                "protocol": "continuum.minds-broker-execution-claim.v1",
                "actionId": actionId,
                "preparationId": preparationId,
                "interactionId": authorization.interactionId,
                "requestSha256": authorization.requestSha256,
                "argumentsSha256": authorization.argumentsSha256,
                "claimedAt": formatter.string(from: claimedAt),
            ]
            guard var bytes = try? JSONSerialization.data(
                withJSONObject: claim,
                options: [.sortedKeys, .withoutEscapingSlashes]
            ) else {
                throw BrokerError.failed("EXECUTION_CLAIM_SERIALIZATION_FAILED")
            }
            bytes.append(0x0A)
            guard existing.count <= executionClaimLedgerByteLimit - bytes.count else {
                throw BrokerError.failed("EXECUTION_CLAIM_LEDGER_TOO_LARGE")
            }
            var written = 0
            try bytes.withUnsafeBytes { rawBuffer in
                guard let base = rawBuffer.baseAddress else {
                    throw BrokerError.failed("EXECUTION_CLAIM_WRITE_FAILED")
                }
                while written < bytes.count {
                    let count = Darwin.write(
                        descriptor,
                        base.advanced(by: written),
                        bytes.count - written
                    )
                    if count < 0, errno == EINTR { continue }
                    guard count > 0 else {
                        throw BrokerError.failed("EXECUTION_CLAIM_WRITE_FAILED")
                    }
                    written += count
                }
            }
            guard Darwin.fsync(descriptor) == 0 else {
                throw BrokerError.failed("EXECUTION_CLAIM_FSYNC_FAILED")
            }
        }
    }
}

private func parseApprovalTimestamp(_ value: Any?) -> Date? {
    guard let text = value as? String, text.count <= 32 else { return nil }
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.date(from: text)
}

private func validateExecutionAuthorization(
    _ raw: Any?,
    operationId: String,
    arguments: [String: Any],
    now: Date = Date()
) throws -> ValidatedExecutionAuthorization {
    let actualArgumentsSha256: String
    do {
        actualArgumentsSha256 = try canonicalArgumentsSha256(arguments)
    } catch {
        throw BrokerError.blocked("INVALID_EXECUTION_AUTHORIZATION")
    }
    guard let authorization = raw as? [String: Any] else {
        throw BrokerError.blocked("INVALID_EXECUTION_AUTHORIZATION")
    }
    let protocolVersion = authorization["protocol"] as? String
    let isDurable = protocolVersion == durableExecutionAuthorizationProtocol
    let expectedKeys: Set<String> = isDurable
        ? [
            "protocol", "actionId", "preparationId", "interactionId",
            "workspaceId", "task", "requestSha256",
            "egressPayloadSha256", "argumentsSha256", "approvedBy",
            "approvedAt", "expiresAt",
        ]
        : [
            "protocol", "interactionId", "workspaceId", "task",
            "requestSha256", "egressPayloadSha256", "argumentsSha256",
            "approvedBy", "approvedAt", "expiresAt",
        ]
    guard
        exactKeys(authorization, expectedKeys),
        protocolVersion == legacyExecutionAuthorizationProtocol || isDurable,
        let interactionId = validPrefixedUUID(
            authorization["interactionId"],
            prefix: "min_"
        ),
        let workspaceId = validPrefixedUUID(
            authorization["workspaceId"],
            prefix: "wsp_"
        ),
        let task = authorization["task"] as? String,
        ["capture", "conversation", "creation", "explanation", "followup", "probe"].contains(task),
        let requestSha256 = validSha256(authorization["requestSha256"]),
        let egressPayloadSha256 = validSha256(
            authorization["egressPayloadSha256"]
        ),
        let argumentsSha256 = validSha256(authorization["argumentsSha256"]),
        let approvedBy = validPrefixedUUID(
            authorization["approvedBy"],
            prefix: "usr_"
        ),
        let approvedAtText = authorization["approvedAt"] as? String,
        let approvedAt = parseApprovalTimestamp(authorization["approvedAt"]),
        let expiresAtText = authorization["expiresAt"] as? String,
        let expiresAt = parseApprovalTimestamp(authorization["expiresAt"]),
        expiresAt > now,
        approvedAt <= now.addingTimeInterval(maximumFutureClockSkewSeconds),
        expiresAt > approvedAt,
        expiresAt.timeIntervalSince(approvedAt) <= maximumExecutionApprovalSeconds,
        argumentsSha256 == actualArgumentsSha256
    else {
        throw BrokerError.blocked("INVALID_EXECUTION_AUTHORIZATION")
    }
    let actionId = isDurable
        ? validPrefixedUUID(authorization["actionId"], prefix: "acn_")
        : nil
    let preparationId = isDurable
        ? validPrefixedUUID(authorization["preparationId"], prefix: "mtp_")
        : nil
    if isDurable, actionId == nil || preparationId == nil {
        throw BrokerError.blocked("INVALID_EXECUTION_AUTHORIZATION")
    }
    if operationId == "message.send" {
        guard
            isDurable,
            let messageText = arguments["messageText"] as? String,
            requestSha256 == sha256UTF8(messageText)
        else {
            throw BrokerError.blocked(
                "DURABLE_EXECUTION_AUTHORIZATION_REQUIRED"
            )
        }
    }
    return ValidatedExecutionAuthorization(
        protocolVersion: protocolVersion!,
        actionId: actionId,
        preparationId: preparationId,
        interactionId: interactionId,
        workspaceId: workspaceId,
        task: task,
        requestSha256: requestSha256,
        egressPayloadSha256: egressPayloadSha256,
        argumentsSha256: argumentsSha256,
        approvedBy: approvedBy,
        approvedAt: approvedAtText,
        expiresAt: expiresAtText
    )
}

private func encodedPathSegment(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
}

private func resolveCall(action: String, parameters: [String: Any]) throws -> ResolvedCall {
    let expectedKeys: Set<String> = action == "channel.execute"
        ? ["providerId", "operationId", "arguments", "authorization"]
        : ["providerId", "operationId", "arguments"]
    guard exactKeys(parameters, expectedKeys) else {
        throw BrokerError.blocked("INVALID_CALL_SHAPE")
    }
    guard
        let providerId = validIdentifier(parameters["providerId"]),
        let operationId = validIdentifier(parameters["operationId"]),
        let arguments = parameters["arguments"] as? [String: Any]
    else {
        throw BrokerError.blocked("INVALID_CALL_SHAPE")
    }
    guard let provider = providers[providerId] else {
        throw BrokerError.blocked("PROVIDER_NOT_ALLOWED")
    }
    guard let operation = provider.operations[operationId] else {
        throw BrokerError.blocked("OPERATION_NOT_ALLOWED")
    }
    var executionAuthorization: ValidatedExecutionAuthorization?
    if action == "channel.call" {
        guard operation.effect == .readOnly else {
            throw BrokerError.blocked("EFFECT_NOT_READ_ONLY")
        }
    } else if action == "channel.execute" {
        guard operation.effect != .readOnly else {
            throw BrokerError.blocked("EFFECT_NOT_EXTERNAL")
        }
        executionAuthorization = try validateExecutionAuthorization(
            parameters["authorization"],
            operationId: operation.id,
            arguments: arguments
        )
    } else {
        throw BrokerError.blocked("ACTION_NOT_ALLOWED")
    }
    return ResolvedCall(
        provider: provider,
        operation: operation,
        arguments: arguments,
        executionAuthorization: executionAuthorization
    )
}

private func makeURL(
    provider: ProviderDefinition,
    path: String,
    query: [URLQueryItem] = []
) throws -> URL {
    guard path.hasPrefix(provider.pathPrefix), !path.contains("..") else {
        throw BrokerError.blocked("PATH_NOT_ALLOWED")
    }
    guard
        let origin = URLComponents(string: provider.origin),
        var components = URLComponents(string: provider.origin + path)
    else {
        throw BrokerError.failed("URL_CONSTRUCTION_FAILED")
    }
    components.queryItems = query.isEmpty ? nil : query
    guard
        let url = components.url,
        url.scheme == "https",
        url.scheme == origin.scheme,
        url.host == origin.host,
        url.port == origin.port
    else {
        throw BrokerError.blocked("UPSTREAM_NOT_ALLOWED")
    }
    return url
}

private func applyAuthorization(
    _ authorization: AuthorizationStyle,
    secret: String,
    to request: inout URLRequest
) {
    switch authorization {
    case .header(let name, let prefix):
        request.setValue(prefix + secret, forHTTPHeaderField: name)
    }
}

private func prepareMindsCall(_ call: ResolvedCall) throws -> PreparedCall {
    let arguments = call.arguments
    switch call.operation.id {
    case "list":
        guard arguments.isEmpty else { throw BrokerError.blocked("UNEXPECTED_ARGUMENTS") }
        return PreparedCall(call: call, target: .mindsList, body: nil)
    case "get":
        guard
            exactKeys(arguments, ["mindId"]),
            let id = validUUID(arguments["mindId"])
        else {
            throw BrokerError.blocked("INVALID_MIND_ID")
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(provider: call.provider, path: "/v1/minds/\(encodedPathSegment(id))")
            ),
            body: nil
        )
    case "balance":
        guard
            exactKeys(arguments, ["mindId"]),
            let id = validUUID(arguments["mindId"])
        else {
            throw BrokerError.blocked("INVALID_MIND_ID")
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(
                    provider: call.provider,
                    path: "/v1/minds/\(encodedPathSegment(id))/credits"
                )
            ),
            body: nil
        )
    case "usage":
        guard
            onlyKeys(
                arguments,
                allowed: ["mindId", "interval", "startTime", "endTime"],
                required: ["mindId"]
            ),
            let id = validUUID(arguments["mindId"])
        else {
            throw BrokerError.blocked("INVALID_USAGE_ARGUMENTS")
        }
        var query: [URLQueryItem] = []
        if let interval = arguments["interval"] {
            guard let value = validOpaque(interval, maximum: 32, pattern: "^[A-Za-z0-9_-]+$") else {
                throw BrokerError.blocked("INVALID_INTERVAL")
            }
            query.append(URLQueryItem(name: "interval", value: value))
        }
        if let start = arguments["startTime"] {
            guard let value = validISO8601(start) else {
                throw BrokerError.blocked("INVALID_START_TIME")
            }
            query.append(URLQueryItem(name: "startTime", value: value))
        }
        if let end = arguments["endTime"] {
            guard let value = validISO8601(end) else {
                throw BrokerError.blocked("INVALID_END_TIME")
            }
            query.append(URLQueryItem(name: "endTime", value: value))
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(
                    provider: call.provider,
                    path: "/v1/minds/\(encodedPathSegment(id))/cognition/usage",
                    query: query
                )
            ),
            body: nil
        )
    case "history":
        guard
            onlyKeys(
                arguments,
                allowed: ["alias", "limit", "after"],
                required: ["alias"]
            ),
            let alias = validOpaque(arguments["alias"], maximum: 160)
        else {
            throw BrokerError.blocked("INVALID_HISTORY_ARGUMENTS")
        }
        let limit = arguments["limit"] as? Int ?? 50
        guard limit >= 1, limit <= 200 else { throw BrokerError.blocked("INVALID_LIMIT") }
        var query = [URLQueryItem(name: "limit", value: String(limit))]
        if let after = arguments["after"] {
            guard let value = validOpaque(after, maximum: 256, pattern: "^[A-Za-z0-9._:=+-]+$") else {
                throw BrokerError.blocked("INVALID_AFTER")
            }
            query.append(URLQueryItem(name: "after", value: value))
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(
                    provider: call.provider,
                    path: "/v1/messaging/histories/\(encodedPathSegment(alias))",
                    query: query
                )
            ),
            body: nil
        )
    case "conversation.get":
        guard
            exactKeys(arguments, ["alias"]),
            let alias = validContinuumAlias(arguments["alias"])
        else {
            throw BrokerError.blocked("INVALID_CONVERSATION_ARGUMENTS")
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(
                    provider: call.provider,
                    path: "/v1/messaging/conversations/\(encodedPathSegment(alias))"
                )
            ),
            body: nil
        )
    case "conversation.create":
        guard
            exactKeys(arguments, ["alias", "mindId"]),
            let alias = validContinuumAlias(arguments["alias"]),
            let mindId = validUUID(arguments["mindId"])
        else {
            throw BrokerError.blocked("INVALID_CONVERSATION_ARGUMENTS")
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(provider: call.provider, path: "/v1/messaging/conversation")
            ),
            body: ["alias": alias, "mindId": mindId]
        )
    case "message.send":
        guard
            exactKeys(arguments, ["alias", "messageText"]),
            let alias = validContinuumAlias(arguments["alias"]),
            let messageText = arguments["messageText"] as? String,
            !messageText.isEmpty,
            Data(messageText.utf8).count <= maximumMessageUTF8Bytes
        else {
            throw BrokerError.blocked("INVALID_MESSAGE_ARGUMENTS")
        }
        return PreparedCall(
            call: call,
            target: .url(
                try makeURL(provider: call.provider, path: "/v1/messaging/message")
            ),
            body: ["alias": alias, "messageText": messageText]
        )
    default:
        throw BrokerError.blocked("OPERATION_NOT_ALLOWED")
    }
}

private func prepareCall(_ call: ResolvedCall) throws -> PreparedCall {
    switch call.provider.id {
    case "minds":
        return try prepareMindsCall(call)
    default:
        throw BrokerError.blocked("PROVIDER_NOT_ALLOWED")
    }
}

private func requestFor(_ prepared: PreparedCall, secret: String) throws -> URLRequest {
    let call = prepared.call
    let url: URL
    switch prepared.target {
    case .mindsList:
        let id = try humanId(from: secret)
        url = try makeURL(
            provider: call.provider,
            path: "/v1/humans/\(encodedPathSegment(id))/minds"
        )
    case .url(let preparedURL):
        url = preparedURL
    }

    var request = URLRequest(url: url)
    request.httpMethod = call.operation.method.rawValue
    request.timeoutInterval = requestTimeout
    request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("ContinuumSecretChannel/0.2", forHTTPHeaderField: "User-Agent")
    if let body = prepared.body {
        guard call.operation.method == .post, JSONSerialization.isValidJSONObject(body) else {
            throw BrokerError.failed("REQUEST_BODY_CONTRACT")
        }
        request.httpBody = try JSONSerialization.data(
            withJSONObject: body,
            options: [.sortedKeys, .withoutEscapingSlashes]
        )
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    } else if call.operation.method == .post {
        throw BrokerError.failed("REQUEST_BODY_MISSING")
    }
    applyAuthorization(call.provider.authorization, secret: secret, to: &request)
    return request
}

private func perform(_ request: URLRequest, secret: String) throws -> (Int, Any) {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
    configuration.timeoutIntervalForRequest = requestTimeout
    configuration.timeoutIntervalForResource = requestTimeout
    configuration.connectionProxyDictionary = ["HTTPEnable": 0, "HTTPSEnable": 0]
    let delegate = BoundedResponseDelegate(byteLimit: upstreamResponseByteLimit)
    let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
    defer { session.invalidateAndCancel() }

    let task = session.dataTask(with: request)
    task.resume()
    if delegate.wait(timeout: .now() + requestTimeout + 1) == .timedOut {
        task.cancel()
        throw BrokerError.failed("UPSTREAM_TIMEOUT")
    }
    let snapshot = delegate.snapshot()
    if let failureCode = snapshot.failureCode {
        throw BrokerError.failed(failureCode)
    }
    guard let status = snapshot.status else {
        throw BrokerError.failed("UPSTREAM_NETWORK_ERROR")
    }
    let data = snapshot.data
    guard (200...299).contains(status) else {
        throw BrokerError.failed("UPSTREAM_HTTP_\(status)")
    }
    if data.isEmpty { return (status, NSNull()) }
    if let json = try? JSONSerialization.jsonObject(with: data) {
        return (status, try sanitize(json, exactSecret: secret))
    }
    guard let text = String(data: data, encoding: .utf8) else {
        throw BrokerError.failed("UPSTREAM_RESPONSE_ENCODING")
    }
    return (status, redactString(text, exactSecret: secret))
}

private func providerStatus() -> [[String: Any]] {
    providerList.map { provider in
        let available = (try? withKey(service: provider.keychainService) { _ in true }) ?? false
        let operations = provider.operations.values
            .sorted { $0.id < $1.id }
            .map { operation in
                [
                    "id": operation.id,
                    "method": operation.method.rawValue,
                    "effect": operation.effect.rawValue,
                ]
            }
        return [
            "id": provider.id,
            "title": provider.title,
            "environmentAliases": provider.environmentAliases,
            "available": available,
            "operations": operations,
        ]
    }
}

private func parseRequest(_ data: Data) throws -> ParsedRequest {
    guard data.count <= requestByteLimit else { throw BrokerError.blocked("REQUEST_TOO_LARGE") }
    guard
        let json = try? JSONSerialization.jsonObject(with: data),
        let dictionary = json as? [String: Any],
        exactKeys(dictionary, ["protocol", "requestId", "operation", "parameters"]),
        dictionary["protocol"] as? String == brokerProtocol,
        let requestId = validOpaque(dictionary["requestId"], maximum: 100),
        let action = validOpaque(dictionary["operation"], maximum: 64),
        let parameters = dictionary["parameters"] as? [String: Any]
    else {
        throw BrokerError.blocked("INVALID_REQUEST")
    }
    return ParsedRequest(requestId: requestId, action: action, parameters: parameters)
}

private func response(
    requestId: String,
    action: String,
    outcome: String,
    keychainAccessed: Bool,
    statusCode: Int?,
    result: Any,
    errorCode: String?
) -> [String: Any] {
    [
        "protocol": brokerProtocol,
        "requestId": requestId,
        "operation": action,
        "outcome": outcome,
        "keychainAccessed": keychainAccessed,
        "keyExposed": false,
        "statusCode": statusCode ?? NSNull(),
        "result": result,
        "errorCode": errorCode ?? NSNull(),
    ]
}

private func safeFailure(
    requestId: String,
    action: String,
    keychainAccessed: Bool,
    error: Error
) -> [String: Any] {
    switch error {
    case BrokerError.blocked(let code):
        return response(
            requestId: requestId,
            action: action,
            outcome: "blocked",
            keychainAccessed: keychainAccessed,
            statusCode: nil,
            result: [:],
            errorCode: code
        )
    case BrokerError.failed(let code):
        let status: Int?
        if code.hasPrefix("UPSTREAM_HTTP_"), let value = Int(code.dropFirst("UPSTREAM_HTTP_".count)) {
            status = value
        } else {
            status = nil
        }
        return response(
            requestId: requestId,
            action: action,
            outcome: "failed",
            keychainAccessed: keychainAccessed,
            statusCode: status,
            result: [:],
            errorCode: code
        )
    default:
        return response(
            requestId: requestId,
            action: action,
            outcome: "failed",
            keychainAccessed: keychainAccessed,
            statusCode: nil,
            result: [:],
            errorCode: "BROKER_INTERNAL_ERROR"
        )
    }
}

private func audit(
    operation: String,
    outcome: String,
    keychainAccessed: Bool,
    statusCode: Int?
) {
    let payload: [String: Any] = [
        "event": "broker_request",
        "operation": operation,
        "outcome": outcome,
        "keychainAccessed": keychainAccessed,
        "statusCode": statusCode ?? NSNull(),
        "keyExposed": false,
        "at": ISO8601DateFormatter().string(from: Date()),
    ]
    guard var data = try? JSONSerialization.data(withJSONObject: payload) else { return }
    data.append(0x0A)
    FileHandle.standardError.write(data)
}

private func handle(
    _ data: Data,
    rateLimiter: SlidingWindowRateLimiter,
    executionLimiter: DispatchSemaphore,
    executionClaims: ExecutionClaimLedger
) -> [String: Any] {
    var requestId = "invalid_request"
    var action = "invalid_request"
    var auditOperation = "invalid_request"
    var keychainAccessed = false
    do {
        let parsed = try parseRequest(data)
        requestId = parsed.requestId
        action = parsed.action
        auditOperation = action
        guard allowedActions.contains(action) else {
            throw BrokerError.blocked("ACTION_NOT_ALLOWED")
        }
        guard executionLimiter.wait(timeout: .now()) == .success else {
            throw BrokerError.blocked("SERVER_BUSY")
        }
        defer { executionLimiter.signal() }
        guard rateLimiter.accept() else { throw BrokerError.blocked("RATE_LIMITED") }

        let output: [String: Any]
        if action == "channel.status" {
            guard parsed.parameters.isEmpty else {
                throw BrokerError.blocked("UNEXPECTED_PARAMETERS")
            }
            keychainAccessed = !providerList.isEmpty
            output = response(
                requestId: requestId,
                action: action,
                outcome: "ok",
                keychainAccessed: keychainAccessed,
                statusCode: nil,
                result: [
                    "policy": "compiled_provider_operations",
                    "autonomousEffect": OperationEffect.readOnly.rawValue,
                    "providers": providerStatus(),
                ],
                errorCode: nil
            )
        } else {
            let call = try resolveCall(
                action: action,
                parameters: parsed.parameters
            )
            let prepared = try prepareCall(call)
            auditOperation = "\(call.provider.id).\(call.operation.id)"
            if action == "channel.execute" {
                guard let authorization = call.executionAuthorization else {
                    throw BrokerError.blocked(
                        "DURABLE_EXECUTION_AUTHORIZATION_REQUIRED"
                    )
                }
                try requireOwnerPresence(
                    authorization,
                    operationId: call.operation.id
                )
            }
            if call.operation.id == "message.send" {
                guard let authorization = call.executionAuthorization else {
                    throw BrokerError.blocked(
                        "DURABLE_EXECUTION_AUTHORIZATION_REQUIRED"
                    )
                }
                try executionClaims.claimBeforeExternalEffect(authorization)
            }
            keychainAccessed = true
            output = try withKey(service: call.provider.keychainService) { secret in
                let upstream = try requestFor(prepared, secret: secret)
                let (status, result) = try perform(upstream, secret: secret)
                return response(
                    requestId: requestId,
                    action: action,
                    outcome: "ok",
                    keychainAccessed: true,
                    statusCode: status,
                    result: [
                        "provider": call.provider.id,
                        "operation": call.operation.id,
                        "effect": call.operation.effect.rawValue,
                        "data": result,
                    ],
                    errorCode: nil
                )
            }
        }

        audit(
            operation: auditOperation,
            outcome: output["outcome"] as? String ?? "failed",
            keychainAccessed: keychainAccessed,
            statusCode: output["statusCode"] as? Int
        )
        return output
    } catch {
        let output = safeFailure(
            requestId: requestId,
            action: action,
            keychainAccessed: keychainAccessed,
            error: error
        )
        audit(
            operation: auditOperation,
            outcome: output["outcome"] as? String ?? "failed",
            keychainAccessed: keychainAccessed,
            statusCode: output["statusCode"] as? Int
        )
        return output
    }
}

private func jsonLine(_ value: [String: Any]) -> Data {
    let valid = JSONSerialization.isValidJSONObject(value)
    let serialized = valid
        ? try? JSONSerialization.data(withJSONObject: value)
        : nil
    let failureCode = valid && serialized != nil
        ? "BROKER_RESPONSE_TOO_LARGE"
        : "SERIALIZATION_FAILED"
    guard var data = serialized, data.count < responseByteLimit else {
        let fallback = response(
            requestId: value["requestId"] as? String ?? "internal",
            action: value["operation"] as? String ?? "internal",
            outcome: "failed",
            keychainAccessed: value["keychainAccessed"] as? Bool ?? false,
            statusCode: nil,
            result: [:],
            errorCode: failureCode
        )
        var fallbackData = try! JSONSerialization.data(withJSONObject: fallback)
        fallbackData.append(0x0A)
        return fallbackData
    }
    data.append(0x0A)
    return data
}

private func writeAll(_ descriptor: Int32, data: Data) {
    data.withUnsafeBytes { rawBuffer in
        guard let base = rawBuffer.baseAddress else { return }
        var written = 0
        while written < data.count {
            let count = Darwin.write(descriptor, base.advanced(by: written), data.count - written)
            if count <= 0 { return }
            written += count
        }
    }
}

private func clientFailure(_ error: BrokerError) -> [String: Any] {
    let output = safeFailure(
        requestId: "invalid_request",
        action: "invalid_request",
        keychainAccessed: false,
        error: error
    )
    audit(
        operation: "invalid_request",
        outcome: output["outcome"] as? String ?? "failed",
        keychainAccessed: false,
        statusCode: nil
    )
    return output
}

private enum LineReadResult {
    case line(Data)
    case tooLarge
    case timedOut
    case truncated
    case failed
}

private func readLine(
    _ descriptor: Int32,
    timeoutMilliseconds: Int32 = clientRequestTimeoutMilliseconds
) -> LineReadResult {
    var output = Data()
    var buffer = [UInt8](repeating: 0, count: 4 * 1024)
    let deadline = DispatchTime.now().uptimeNanoseconds
        + UInt64(max(1, timeoutMilliseconds)) * 1_000_000
    while true {
        let now = DispatchTime.now().uptimeNanoseconds
        guard now < deadline else { return .timedOut }
        let remainingNanoseconds = deadline - now
        let roundedMilliseconds = max(1, (remainingNanoseconds + 999_999) / 1_000_000)
        let remainingMilliseconds = Int32(
            min(UInt64(Int32.max), roundedMilliseconds)
        )
        var state = pollfd(fd: descriptor, events: Int16(POLLIN), revents: 0)
        let pollResult = Darwin.poll(&state, 1, remainingMilliseconds)
        if pollResult == 0 { return .timedOut }
        if pollResult < 0 {
            if errno == EINTR { continue }
            return .failed
        }
        if state.revents & Int16(POLLIN) == 0 {
            return state.revents & Int16(POLLHUP) != 0 ? .truncated : .failed
        }
        let remainingCapacity = min(
            buffer.count,
            requestByteLimit - output.count + 1
        )
        let count = buffer.withUnsafeMutableBytes { rawBuffer in
            Darwin.read(descriptor, rawBuffer.baseAddress, remainingCapacity)
        }
        if count == 0 { return .truncated }
        if count < 0 {
            if errno == EINTR { continue }
            return .failed
        }
        let received = buffer.prefix(Int(count))
        if let newline = received.firstIndex(of: 0x0A) {
            let prefix = received[..<newline]
            guard output.count + prefix.count <= requestByteLimit else {
                return .tooLarge
            }
            output.append(contentsOf: prefix)
            return .line(output)
        }
        guard output.count + received.count <= requestByteLimit else {
            return .tooLarge
        }
        output.append(contentsOf: received)
    }
}

private func secureDirectory(for socketPath: String) throws {
    let directory = (socketPath as NSString).deletingLastPathComponent
    try FileManager.default.createDirectory(
        atPath: directory,
        withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700]
    )
    var info = stat()
    guard lstat(directory, &info) == 0 else { throw BrokerError.failed("RUNTIME_DIR_STAT_FAILED") }
    guard (info.st_mode & S_IFMT) == S_IFDIR, info.st_uid == getuid() else {
        throw BrokerError.failed("RUNTIME_DIR_UNTRUSTED")
    }
    guard (info.st_mode & 0o077) == 0 else { throw BrokerError.failed("RUNTIME_DIR_PERMISSIONS") }
}

private func socketAddress(for socketPath: String) throws -> (sockaddr_un, socklen_t) {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let pathBytes = Array(socketPath.utf8CString)
    let capacity = MemoryLayout.size(ofValue: address.sun_path)
    guard pathBytes.count <= capacity else {
        throw BrokerError.failed("SOCKET_PATH_TOO_LONG")
    }
    withUnsafeMutableBytes(of: &address.sun_path) { buffer in
        buffer.initializeMemory(as: UInt8.self, repeating: 0)
        for (index, byte) in pathBytes.enumerated() {
            buffer[index] = UInt8(bitPattern: byte)
        }
    }
    return (
        address,
        socklen_t(MemoryLayout<sa_family_t>.size + pathBytes.count)
    )
}

private func socketIsActive(path: String) throws -> Bool {
    var (address, length) = try socketAddress(for: path)
    let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
    guard descriptor >= 0 else { throw BrokerError.failed("SOCKET_CREATE_FAILED") }
    defer { Darwin.close(descriptor) }
    let status = withUnsafePointer(to: &address) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            Darwin.connect(descriptor, $0, length)
        }
    }
    return status == 0
}

private func makeListener(socketPath: String) throws -> Int32 {
    try secureDirectory(for: socketPath)
    var existing = stat()
    if lstat(socketPath, &existing) == 0 {
        guard
            (existing.st_mode & S_IFMT) == S_IFSOCK,
            existing.st_uid == getuid(),
            existing.st_nlink == 1,
            (existing.st_mode & 0o077) == 0
        else {
            throw BrokerError.failed("SOCKET_PATH_OCCUPIED")
        }
        guard try !socketIsActive(path: socketPath) else {
            throw BrokerError.failed("SOCKET_ALREADY_ACTIVE")
        }
        guard Darwin.unlink(socketPath) == 0 else {
            throw BrokerError.failed("SOCKET_STALE_REMOVE_FAILED")
        }
    } else if errno != ENOENT {
        throw BrokerError.failed("SOCKET_PATH_STAT_FAILED")
    }
    let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
    guard descriptor >= 0 else { throw BrokerError.failed("SOCKET_CREATE_FAILED") }
    let addressParts: (sockaddr_un, socklen_t)
    do {
        addressParts = try socketAddress(for: socketPath)
    } catch {
        Darwin.close(descriptor)
        throw error
    }
    var address = addressParts.0
    let length = addressParts.1
    let bindStatus = withUnsafePointer(to: &address) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            Darwin.bind(descriptor, $0, length)
        }
    }
    guard bindStatus == 0 else {
        Darwin.close(descriptor)
        throw BrokerError.failed("SOCKET_BIND_FAILED")
    }
    guard chmod(socketPath, 0o600) == 0, listen(descriptor, 16) == 0 else {
        Darwin.close(descriptor)
        _ = Darwin.unlink(socketPath)
        throw BrokerError.failed("SOCKET_LISTEN_FAILED")
    }
    return descriptor
}

private func runServer(socketPath: String) throws -> Never {
    let runtimeDirectory = (socketPath as NSString).deletingLastPathComponent
    try secureDirectory(for: socketPath)
    let executionClaims = try ExecutionClaimLedger(
        runtimeDirectory: runtimeDirectory
    )
    let listener = try makeListener(socketPath: socketPath)
    let rateLimiter = SlidingWindowRateLimiter()
    let clientLimiter = DispatchSemaphore(value: clientReadLimit)
    let executionLimiter = DispatchSemaphore(value: concurrentLimit)
    signal(SIGPIPE, SIG_IGN)
    signal(SIGTERM, SIG_IGN)
    signal(SIGINT, SIG_IGN)

    let shutdown: @Sendable () -> Void = {
        Darwin.close(listener)
        _ = Darwin.unlink(socketPath)
        exit(0)
    }
    let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
    term.setEventHandler(handler: shutdown)
    term.resume()
    let interrupt = DispatchSource.makeSignalSource(signal: SIGINT, queue: .global())
    interrupt.setEventHandler(handler: shutdown)
    interrupt.resume()

    while true {
        let client = accept(listener, nil, nil)
        if client < 0 {
            if errno == EINTR { continue }
            throw BrokerError.failed("SOCKET_ACCEPT_FAILED")
        }
        guard clientLimiter.wait(timeout: .now()) == .success else {
            Darwin.close(client)
            continue
        }
        DispatchQueue.global(qos: .utility).async {
            defer {
                Darwin.close(client)
                clientLimiter.signal()
            }
            let output: [String: Any]
            switch readLine(client) {
            case .line(let request):
                output = handle(
                    request,
                    rateLimiter: rateLimiter,
                    executionLimiter: executionLimiter,
                    executionClaims: executionClaims
                )
            case .tooLarge:
                output = clientFailure(BrokerError.blocked("REQUEST_TOO_LARGE"))
            case .timedOut:
                output = clientFailure(BrokerError.blocked("CLIENT_REQUEST_TIMEOUT"))
            case .truncated:
                output = clientFailure(BrokerError.blocked("TRUNCATED_REQUEST"))
            case .failed:
                output = clientFailure(BrokerError.failed("SOCKET_READ_FAILED"))
            }
            writeAll(client, data: jsonLine(output))
        }
    }
}

private func selfTest() -> Int32 {
    let sentinel = "aaaaaaaaaa.bbbbbbbbbb.cccccccccc"
    guard let sanitized = try? sanitize(
        [
            "authorization": sentinel,
            "nested": ["value": sentinel],
            sentinel: "credential-shaped field name",
            "safe": "ok",
        ],
        exactSecret: sentinel
    ), let dictionary = sanitized as? [String: Any] else { return 1 }
    guard dictionary["authorization"] as? String == "[REDACTED_CREDENTIAL_FIELD]" else { return 1 }
    guard String(describing: dictionary).contains(sentinel) == false else { return 1 }
    guard dictionary["safe"] as? String == "ok" else { return 1 }
    guard providers.count == 1, providers["minds"]?.operations.count == 8 else { return 1 }

    let validParameters: [String: Any] = [
        "providerId": "minds",
        "operationId": "get",
        "arguments": ["mindId": "00000000-0000-0000-0000-000000000000"],
    ]
    guard let call = try? resolveCall(action: "channel.call", parameters: validParameters) else {
        return 1
    }
    guard let prepared = try? prepareCall(call) else { return 1 }
    guard let request = try? requestFor(prepared, secret: sentinel) else { return 1 }
    guard request.httpMethod == "GET", request.url?.host == "api.build.hellominds.ai" else { return 1 }
    guard request.value(forHTTPHeaderField: "X-Api-Key") == sentinel else { return 1 }

    let executionArguments: [String: Any] = [
        "alias": "ctm-00000000000000000000-probe",
        "messageText": "Broker self-test payload",
    ]
    // Cross-runtime vector generated by memory-kernel's canonical JSON. This
    // prevents JavaScript and Foundation from silently disagreeing once a
    // real conversation contains Unicode, a slash, a newline, or U+2028.
    let unicodeExecutionArguments: [String: Any] = [
        "alias": "ctm-00000000000000000000-explanation",
        "messageText": "中文对话 / line\nemoji 😀 and U+2028 \u{2028}",
    ]
    guard
        (try? canonicalArgumentsSha256(unicodeExecutionArguments))
            == "sha256:3ee0fa8eabf5fd945e4cebb44d88a397d9e93e9063b023a8da675d9613b86096"
    else { return 1 }
    let now = Date()
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let argumentsSha256 = try? canonicalArgumentsSha256(executionArguments) else { return 1 }
    let executionAuthorization: [String: Any] = [
        "protocol": durableExecutionAuthorizationProtocol,
        "actionId": "acn_00000000-0000-4000-8000-000000000000",
        "preparationId": "mtp_00000000-0000-4000-8000-000000000000",
        "interactionId": "min_00000000-0000-0000-0000-000000000000",
        "workspaceId": "wsp_00000000-0000-0000-0000-000000000000",
        "task": "probe",
        "requestSha256": sha256UTF8("Broker self-test payload"),
        "egressPayloadSha256": "sha256:" + String(repeating: "2", count: 64),
        "argumentsSha256": argumentsSha256,
        "approvedBy": "usr_00000000-0000-0000-0000-000000000000",
        "approvedAt": formatter.string(from: now),
        "expiresAt": formatter.string(from: now.addingTimeInterval(300)),
    ]
    // Shape-only validation is intentionally not an execution proof. The
    // server path additionally invokes requireOwnerPresence before any
    // claim, Keychain read, or network request. Self-test never prompts.
    let executionParameters: [String: Any] = [
        "providerId": "minds",
        "operationId": "message.send",
        "arguments": executionArguments,
        "authorization": executionAuthorization,
    ]
    guard
        let executionCall = try? resolveCall(
            action: "channel.execute",
            parameters: executionParameters
        ),
        let executionPrepared = try? prepareCall(executionCall),
        let executionRequest = try? requestFor(executionPrepared, secret: sentinel),
        executionRequest.httpMethod == "POST",
        executionRequest.url?.path == "/v1/messaging/message",
        executionRequest.value(forHTTPHeaderField: "Content-Type") == "application/json",
        let executionBody = executionRequest.httpBody,
        let executionJSON = try? JSONSerialization.jsonObject(with: executionBody) as? [String: String],
        executionJSON == [
            "alias": "ctm-00000000000000000000-probe",
            "messageText": "Broker self-test payload",
        ]
    else {
        return 1
    }

    do {
        var swappedArguments = executionArguments
        swappedArguments["messageText"] = "different body"
        var swappedAuthorization = executionAuthorization
        swappedAuthorization["argumentsSha256"] = try canonicalArgumentsSha256(
            swappedArguments
        )
        _ = try resolveCall(action: "channel.execute", parameters: [
            "providerId": "minds",
            "operationId": "message.send",
            "arguments": swappedArguments,
            "authorization": swappedAuthorization,
        ])
        return 1
    } catch BrokerError.blocked(let code)
        where code == "DURABLE_EXECUTION_AUTHORIZATION_REQUIRED" {
        // Expected: requestSha256 binds the exact messageText bytes.
    } catch {
        return 1
    }

    let claimDirectory = FileManager.default.temporaryDirectory
        .appendingPathComponent("continuum-broker-self-test-\(UUID().uuidString)")
    do {
        try FileManager.default.createDirectory(
            at: claimDirectory,
            withIntermediateDirectories: false,
            attributes: [.posixPermissions: 0o700]
        )
        defer { try? FileManager.default.removeItem(at: claimDirectory) }
        let validated = try validateExecutionAuthorization(
            executionAuthorization,
            operationId: "message.send",
            arguments: executionArguments,
            now: now
        )
        let firstLedger = try ExecutionClaimLedger(
            runtimeDirectory: claimDirectory.path
        )
        try firstLedger.claimBeforeExternalEffect(validated, claimedAt: now)
        let reopenedLedger = try ExecutionClaimLedger(
            runtimeDirectory: claimDirectory.path
        )
        do {
            try reopenedLedger.claimBeforeExternalEffect(validated, claimedAt: now)
            return 1
        } catch BrokerError.blocked(let code)
            where code == "BROKER_EXECUTION_AUTHORIZATION_REPLAY" {
            // Expected: the pre-send claim survives a Broker restart.
        }
    } catch {
        return 1
    }

    do {
        _ = try resolveCall(action: "channel.call", parameters: [
            "providerId": "minds",
            "operationId": "message.send",
            "arguments": executionArguments,
        ])
        return 1
    } catch BrokerError.blocked(let code) where code == "EFFECT_NOT_READ_ONLY" {
        // Expected: the read-only lane cannot reach an external-effect operation.
    } catch {
        return 1
    }

    do {
        _ = try resolveCall(action: "channel.execute", parameters: [
            "providerId": "minds",
            "operationId": "get",
            "arguments": ["mindId": "00000000-0000-0000-0000-000000000000"],
            "authorization": executionAuthorization,
        ])
        return 1
    } catch BrokerError.blocked(let code) where code == "EFFECT_NOT_EXTERNAL" {
        // Expected: the external-effect lane cannot be used for ordinary reads.
    } catch {
        return 1
    }

    do {
        var tamperedAuthorization = executionAuthorization
        tamperedAuthorization["argumentsSha256"] = "sha256:" + String(repeating: "f", count: 64)
        _ = try resolveCall(action: "channel.execute", parameters: [
            "providerId": "minds",
            "operationId": "message.send",
            "arguments": executionArguments,
            "authorization": tamperedAuthorization,
        ])
        return 1
    } catch BrokerError.blocked(let code) where code == "INVALID_EXECUTION_AUTHORIZATION" {
        // Expected: the approval is bound to the exact fixed-operation arguments.
    } catch {
        return 1
    }

    var sockets = [Int32](repeating: -1, count: 2)
    guard socketpair(AF_UNIX, SOCK_STREAM, 0, &sockets) == 0 else { return 1 }
    defer {
        Darwin.close(sockets[0])
        Darwin.close(sockets[1])
    }
    writeAll(sockets[0], data: Data("{\"selfTest\":true}\n".utf8))
    switch readLine(sockets[1], timeoutMilliseconds: 100) {
    case .line(let data):
        guard String(data: data, encoding: .utf8) == "{\"selfTest\":true}" else { return 1 }
    default:
        return 1
    }
    switch readLine(sockets[1], timeoutMilliseconds: 10) {
    case .timedOut:
        break
    default:
        return 1
    }

    let maliciousParameters: [String: Any] = [
        "providerId": "minds",
        "operationId": "get",
        "arguments": [
            "mindId": "00000000-0000-0000-0000-000000000000",
            "url": "https://example.com",
        ],
    ]
    do {
        let malicious = try resolveCall(action: "channel.call", parameters: maliciousParameters)
        _ = try prepareCall(malicious)
        return 1
    } catch BrokerError.blocked {
        // Expected: arbitrary destinations are rejected before any network call.
    } catch {
        return 1
    }

    do {
        _ = try resolveCall(action: "channel.call", parameters: [
            "providerId": "unknown",
            "operationId": "get",
            "arguments": [:],
        ])
        return 1
    } catch BrokerError.blocked {
        // Expected: only compiled providers are selectable.
    } catch {
        return 1
    }

    print("{\"outcome\":\"self_test_passed\",\"providers\":1,\"operations\":8,\"keyValuesRead\":0,\"keyExposed\":false,\"networkCalls\":0}")
    return 0
}

let runtimeArguments = Array(CommandLine.arguments.dropFirst())
if runtimeArguments == ["--self-test"] {
    exit(selfTest())
}

guard
    runtimeArguments.count == 2,
    runtimeArguments[0] == "--socket",
    runtimeArguments[1].hasPrefix("/"),
    URL(fileURLWithPath: runtimeArguments[1]).standardizedFileURL.path == runtimeArguments[1]
else {
    FileHandle.standardError.write(Data("missing --socket\n".utf8))
    exit(64)
}

do {
    try runServer(socketPath: runtimeArguments[1])
} catch {
    FileHandle.standardError.write(
        Data("{\"event\":\"broker_stopped\",\"outcome\":\"failed\",\"keyExposed\":false}\n".utf8)
    )
    exit(1)
}
