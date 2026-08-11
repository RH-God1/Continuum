import Darwin
import Foundation
import Security

private enum ACLManagerError: Error {
    case usage
    case itemNotFound
    case trustedApplicationFailed(OSStatus)
    case accessReadFailed(OSStatus)
    case aclReadFailed(OSStatus)
    case aclUpdateFailed(OSStatus)
    case noSecretReadACL
    case accessUpdateFailed(OSStatus)
    case untrustedApplicationPath
}

private func findItem(service: String, account: String) throws -> SecKeychainItem {
    var item: SecKeychainItem?
    let status = service.withCString { servicePointer in
        account.withCString { accountPointer in
            SecKeychainFindGenericPassword(
                nil,
                UInt32(strlen(servicePointer)),
                servicePointer,
                UInt32(strlen(accountPointer)),
                accountPointer,
                nil,
                nil,
                &item
            )
        }
    }
    guard status == errSecSuccess, let item else { throw ACLManagerError.itemNotFound }
    return item
}

private func validateTrustedApplicationPath(_ applicationPath: String) throws -> String {
    let applicationURL = URL(fileURLWithPath: applicationPath).standardizedFileURL
    let canonicalPath = applicationURL.path
    var applicationInfo = stat()
    guard
        applicationPath == canonicalPath,
        lstat(canonicalPath, &applicationInfo) == 0,
        (applicationInfo.st_mode & S_IFMT) == S_IFREG,
        applicationInfo.st_nlink == 1,
        applicationInfo.st_uid == getuid() || applicationInfo.st_uid == 0,
        (applicationInfo.st_mode & 0o022) == 0,
        (applicationInfo.st_mode & 0o111) != 0,
        applicationURL.resolvingSymlinksInPath().path == canonicalPath
    else {
        throw ACLManagerError.untrustedApplicationPath
    }
    return canonicalPath
}

private func setTrustedApplication(
    service: String,
    account: String,
    applicationPath: String
) throws {
    let canonicalPath = try validateTrustedApplicationPath(applicationPath)
    let item = try findItem(service: service, account: account)
    var trustedApplication: SecTrustedApplication?
    let trustedStatus = SecTrustedApplicationCreateFromPath(
        canonicalPath,
        &trustedApplication
    )
    guard trustedStatus == errSecSuccess, let trustedApplication else {
        throw ACLManagerError.trustedApplicationFailed(trustedStatus)
    }
    var access: SecAccess?
    let accessStatus = SecKeychainItemCopyAccess(item, &access)
    guard accessStatus == errSecSuccess, let access else {
        throw ACLManagerError.accessReadFailed(accessStatus)
    }

    // A generic-password item can contain more than one ACL that is capable of
    // revealing the secret. Mutating only one entry leaves older trusted apps
    // able to decrypt. Replace every matching read/export ACL in place, while
    // preserving its description and prompt selector.
    let secretReadAuthorizations: [CFString] = [
        kSecACLAuthorizationDecrypt,
        kSecACLAuthorizationDerive,
        kSecACLAuthorizationExportClear,
        kSecACLAuthorizationExportWrapped,
        kSecACLAuthorizationMAC,
        kSecACLAuthorizationSign,
    ]
    var seenACLs = Set<UInt>()
    var updatedACLs = 0
    let trustedApplicationDoesNotPrompt = SecKeychainPromptSelector()
    for authorization in secretReadAuthorizations {
        guard let matches = SecAccessCopyMatchingACLList(access, authorization) else {
            continue
        }
        for index in 0..<CFArrayGetCount(matches) {
            guard let rawACL = CFArrayGetValueAtIndex(matches, index) else { continue }
            let identity = UInt(bitPattern: rawACL)
            guard seenACLs.insert(identity).inserted else { continue }
            let acl = unsafeBitCast(rawACL, to: SecACL.self)
            var existingApplications: CFArray?
            var description: CFString?
            var promptSelector = SecKeychainPromptSelector()
            let copyStatus = SecACLCopyContents(
                acl,
                &existingApplications,
                &description,
                &promptSelector
            )
            guard copyStatus == errSecSuccess, let description else {
                throw ACLManagerError.aclReadFailed(copyStatus)
            }
            let setStatus = SecACLSetContents(
                acl,
                [trustedApplication] as CFArray,
                description,
                trustedApplicationDoesNotPrompt
            )
            guard setStatus == errSecSuccess else {
                throw ACLManagerError.aclUpdateFailed(setStatus)
            }
            updatedACLs += 1
        }
    }
    guard updatedACLs > 0 else { throw ACLManagerError.noSecretReadACL }

    let updateStatus = SecKeychainItemSetAccess(item, access)
    guard updateStatus == errSecSuccess else {
        throw ACLManagerError.accessUpdateFailed(updateStatus)
    }
}

let runtimeArguments = Array(CommandLine.arguments.dropFirst())
if runtimeArguments == ["--self-test"] {
    guard (try? validateTrustedApplicationPath(CommandLine.arguments[0])) != nil else {
        exit(1)
    }
    print("{\"outcome\":\"self_test_passed\",\"secretDataRead\":false}")
    exit(0)
}

var options: [String: String] = [:]
if runtimeArguments.count == 7, runtimeArguments.first == "set-trusted-app" {
    var index = 1
    while index < runtimeArguments.count {
        let flag = runtimeArguments[index]
        let argumentIndex = index + 1
        if
            !["--service", "--account", "--app"].contains(flag) ||
            argumentIndex >= runtimeArguments.count ||
            options[flag] != nil
        {
            options.removeAll()
            break
        }
        options[flag] = runtimeArguments[argumentIndex]
        index += 2
    }
}

guard
    let service = options["--service"],
    let account = options["--account"],
    let application = options["--app"],
    options.count == 3,
    !service.isEmpty,
    !account.isEmpty,
    application.hasPrefix("/")
else {
    FileHandle.standardError.write(
        Data("usage: continuum-keychain-acl set-trusted-app --service <name> --account <name> --app <absolute-path>\n".utf8)
    )
    exit(64)
}

do {
    try setTrustedApplication(
        service: service,
        account: account,
        applicationPath: application
    )
    print("{\"outcome\":\"trusted_application_replaced\",\"secretDataRead\":false}")
} catch ACLManagerError.itemNotFound {
    FileHandle.standardError.write(
        Data("{\"outcome\":\"failed\",\"errorCode\":\"KEYCHAIN_ITEM_NOT_FOUND\",\"secretDataRead\":false}\n".utf8)
    )
    exit(2)
} catch ACLManagerError.untrustedApplicationPath {
    FileHandle.standardError.write(
        Data("{\"outcome\":\"failed\",\"errorCode\":\"UNTRUSTED_APPLICATION_PATH\",\"secretDataRead\":false}\n".utf8)
    )
    exit(3)
} catch {
    FileHandle.standardError.write(
        Data("{\"outcome\":\"failed\",\"errorCode\":\"ACL_UPDATE_FAILED\",\"secretDataRead\":false}\n".utf8)
    )
    exit(1)
}
