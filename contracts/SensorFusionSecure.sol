// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract SensorFusionSecure is ZamaEthereumConfig {

    struct SensorInput {
        bytes32 sensorId;
        euint32 encryptedReading;
        uint256 timestamp;
        address producer;
    }

    struct FusionSession {
        bytes32 sessionId;
        bytes32[] sensorIds;
        euint32 fusedValue;
        uint256 createdAt;
        address creator;
        bool finalized;
        bool decrypted;
        uint32 clearValue;
    }

    mapping(bytes32 => SensorInput) private sensorInputs;
    mapping(bytes32 => FusionSession) private fusionSessions;

    bytes32[] private allSensorIds;
    bytes32[] private allSessionIds;

    event SensorRegistered(bytes32 indexed sensorId, address indexed producer);
    event SensorReadingUpdated(bytes32 indexed sensorId);
    event FusionSessionCreated(bytes32 indexed sessionId);
    event FusionUpdated(bytes32 indexed sessionId);
    event FusionFinalized(bytes32 indexed sessionId);
    event FusionDecrypted(bytes32 indexed sessionId, uint32 clearValue);

    constructor() ZamaEthereumConfig() {}

    function registerSensor(
        bytes32 sensorId,
        externalEuint32 encryptedReading,
        bytes calldata inputProof
    ) external {
        require(sensorInputs[sensorId].producer == address(0), "exists");
        euint32 value = FHE.fromExternal(encryptedReading, inputProof);
        require(FHE.isInitialized(value), "invalid");

        sensorInputs[sensorId] = SensorInput({
            sensorId: sensorId,
            encryptedReading: value,
            timestamp: block.timestamp,
            producer: msg.sender
        });

        FHE.allowThis(sensorInputs[sensorId].encryptedReading);

        allSensorIds.push(sensorId);
        emit SensorRegistered(sensorId, msg.sender);
    }

    function updateSensorReading(
        bytes32 sensorId,
        externalEuint32 encryptedReading,
        bytes calldata inputProof
    ) external {
        SensorInput storage input = sensorInputs[sensorId];
        require(input.producer == msg.sender, "forbidden");

        euint32 value = FHE.fromExternal(encryptedReading, inputProof);
        require(FHE.isInitialized(value), "invalid");

        input.encryptedReading = value;
        input.timestamp = block.timestamp;

        FHE.allowThis(input.encryptedReading);

        emit SensorReadingUpdated(sensorId);
    }

    function createFusionSession(
        bytes32 sessionId,
        bytes32[] calldata sensorIds
    ) external {
        require(fusionSessions[sessionId].creator == address(0), "exists");
        require(sensorIds.length > 0, "empty");

        euint32 accumulator = FHE.asEuint32(0);

        for (uint256 i = 0; i < sensorIds.length; i++) {
            require(sensorInputs[sensorIds[i]].producer != address(0), "missing");
            accumulator = FHE.add(accumulator, sensorInputs[sensorIds[i]].encryptedReading);
        }

        fusionSessions[sessionId] = FusionSession({
            sessionId: sessionId,
            sensorIds: sensorIds,
            fusedValue: accumulator,
            createdAt: block.timestamp,
            creator: msg.sender,
            finalized: false,
            decrypted: false,
            clearValue: 0
        });

        FHE.allowThis(fusionSessions[sessionId].fusedValue);

        allSessionIds.push(sessionId);
        emit FusionSessionCreated(sessionId);
    }

    function recomputeFusion(bytes32 sessionId) external {
        FusionSession storage session = fusionSessions[sessionId];
        require(session.creator != address(0), "missing");
        require(!session.finalized, "locked");

        euint32 accumulator = FHE.asEuint32(0);

        for (uint256 i = 0; i < session.sensorIds.length; i++) {
            bytes32 sid = session.sensorIds[i];
            accumulator = FHE.add(accumulator, sensorInputs[sid].encryptedReading);
        }

        session.fusedValue = accumulator;
        FHE.allowThis(session.fusedValue);

        emit FusionUpdated(sessionId);
    }

    function finalizeFusion(bytes32 sessionId) external {
        FusionSession storage session = fusionSessions[sessionId];
        require(session.creator == msg.sender, "forbidden");
        require(!session.finalized, "done");

        session.finalized = true;
        FHE.makePubliclyDecryptable(session.fusedValue);

        emit FusionFinalized(sessionId);
    }

    function verifyFusionDecryption(
        bytes32 sessionId,
        bytes calldata abiEncodedClearValue,
        bytes calldata decryptionProof
    ) external {
        FusionSession storage session = fusionSessions[sessionId];
        require(session.finalized, "not ready");
        require(!session.decrypted, "verified");

        bytes32;
        cts[0] = FHE.toBytes32(session.fusedValue);

        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);

        uint32 decoded = abi.decode(abiEncodedClearValue, (uint32));
        session.clearValue = decoded;
        session.decrypted = true;

        emit FusionDecrypted(sessionId, decoded);
    }

    function getEncryptedSensor(bytes32 sensorId) external view returns (euint32) {
        require(sensorInputs[sensorId].producer != address(0), "missing");
        return sensorInputs[sensorId].encryptedReading;
    }

    function getEncryptedFusion(bytes32 sessionId) external view returns (euint32) {
        require(fusionSessions[sessionId].creator != address(0), "missing");
        return fusionSessions[sessionId].fusedValue;
    }

    function getFusionMetadata(bytes32 sessionId) external view returns (
        bytes32 id,
        uint256 createdAt,
        address creator,
        bool finalized,
        bool decrypted,
        uint32 clearValue,
        bytes32[] memory sensorIds
    ) {
        FusionSession storage session = fusionSessions[sessionId];
        require(session.creator != address(0), "missing");

        return (
            session.sessionId,
            session.createdAt,
            session.creator,
            session.finalized,
            session.decrypted,
            session.clearValue,
            session.sensorIds
        );
    }

    function listSensors() external view returns (bytes32[] memory) {
        return allSensorIds;
    }

    function listFusionSessions() external view returns (bytes32[] memory) {
        return allSessionIds;
    }

    function isAvailable() public pure returns (bool) {
        return true;
    }
}
