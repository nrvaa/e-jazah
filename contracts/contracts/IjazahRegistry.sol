// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title IjazahRegistry
/// @notice Menyimpan sidik jari (SHA-256) dokumen ijazah di blockchain.
///         Data pribadi TIDAK disimpan on-chain: hanya hash dokumen dan hash metadata.
contract IjazahRegistry is AccessControl, Pausable {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    struct Record {
        bytes32 metaHash;
        address issuer;
        uint64 issuedAt;
        uint64 revokedAt;
        bool exists;
    }

    mapping(bytes32 docHash => Record) private _records;

    uint256 public totalIssued;
    uint256 public totalRevoked;

    event IjazahIssued(bytes32 indexed docHash, bytes32 indexed metaHash, address indexed issuer, uint64 issuedAt);
    event IjazahRevoked(bytes32 indexed docHash, address indexed revokedBy, string reason, uint64 revokedAt);

    error InvalidHash();
    error AlreadyIssued(bytes32 docHash);
    error NotFound(bytes32 docHash);
    error AlreadyRevoked(bytes32 docHash);
    error ReasonRequired();

    constructor(address admin) {
        if (admin == address(0)) revert InvalidHash();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
    }

    /// @notice Mencatat ijazah baru. Hanya akun dengan ISSUER_ROLE.
    function issue(bytes32 docHash, bytes32 metaHash) external onlyRole(ISSUER_ROLE) whenNotPaused {
        if (docHash == bytes32(0) || metaHash == bytes32(0)) revert InvalidHash();
        if (_records[docHash].exists) revert AlreadyIssued(docHash);

        uint64 nowTs = uint64(block.timestamp);
        _records[docHash] = Record({metaHash: metaHash, issuer: msg.sender, issuedAt: nowTs, revokedAt: 0, exists: true});
        unchecked {
            ++totalIssued;
        }
        emit IjazahIssued(docHash, metaHash, msg.sender, nowTs);
    }

    /// @notice Mencabut ijazah (misal: pemalsuan data, salah terbit).
    function revoke(bytes32 docHash, string calldata reason) external onlyRole(ISSUER_ROLE) whenNotPaused {
        Record storage r = _records[docHash];
        if (!r.exists) revert NotFound(docHash);
        if (r.revokedAt != 0) revert AlreadyRevoked(docHash);
        if (bytes(reason).length == 0) revert ReasonRequired();

        uint64 nowTs = uint64(block.timestamp);
        r.revokedAt = nowTs;
        unchecked {
            ++totalRevoked;
        }
        emit IjazahRevoked(docHash, msg.sender, reason, nowTs);
    }

    /// @notice Verifikasi publik. valid = tercatat dan belum dicabut.
    function verify(bytes32 docHash)
        external
        view
        returns (bool valid, bool exists, bool revoked, address issuer, uint64 issuedAt, uint64 revokedAt, bytes32 metaHash)
    {
        Record memory r = _records[docHash];
        revoked = r.revokedAt != 0;
        return (r.exists && !revoked, r.exists, revoked, r.issuer, r.issuedAt, r.revokedAt, r.metaHash);
    }

    /// @notice Kill-switch saat insiden (misal kunci issuer bocor).
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
