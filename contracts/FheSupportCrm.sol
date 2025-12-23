pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FheSupportCrm is ZamaEthereumConfig {
    
    // Structure to store encrypted customer support data
    struct SupportTicket {
        address customerAddress;        // Customer's wallet address
        euint32 encryptedMessage;       // FHE-encrypted support message
        uint256 timestamp;              // Time of ticket creation
        bool resolved;                  // Resolution status
        uint32 decryptedMessage;        // Decrypted message (after verification)
    }
    
    // Mapping from ticket ID to SupportTicket struct
    mapping(uint256 => SupportTicket) public supportTickets;
    
    // Array to store all ticket IDs
    uint256[] public ticketIds;
    
    // Events for ticket creation and resolution
    event TicketCreated(uint256 indexed ticketId, address indexed customer);
    event TicketResolved(uint256 indexed ticketId, uint32 decryptedMessage);
    
    constructor() ZamaEthereumConfig() {
    }
    
    // Create a new encrypted support ticket
    function createTicket(
        externalEuint32 encryptedMessage,
        bytes calldata inputProof
    ) external {
        // Generate unique ticket ID
        uint256 ticketId = ticketIds.length;
        
        // Validate encrypted input
        require(FHE.isInitialized(FHE.fromExternal(encryptedMessage, inputProof)), "Invalid encrypted message");
        
        // Store ticket data
        supportTickets[ticketId] = SupportTicket({
            customerAddress: msg.sender,
            encryptedMessage: FHE.fromExternal(encryptedMessage, inputProof),
            timestamp: block.timestamp,
            resolved: false,
            decryptedMessage: 0
        });
        
        // Allow contract to use the encrypted value
        FHE.allowThis(supportTickets[ticketId].encryptedMessage);
        
        // Make encrypted value publicly decryptable
        FHE.makePubliclyDecryptable(supportTickets[ticketId].encryptedMessage);
        
        // Add ticket ID to array
        ticketIds.push(ticketId);
        
        // Emit ticket creation event
        emit TicketCreated(ticketId, msg.sender);
    }
    
    // Resolve a support ticket by decrypting the message
    function resolveTicket(
        uint256 ticketId,
        bytes memory abiEncodedClearMessage,
        bytes memory decryptionProof
    ) external {
        // Check ticket exists
        require(ticketIds[ticketId] == ticketId, "Ticket does not exist");
        
        // Check ticket is not already resolved
        require(!supportTickets[ticketId].resolved, "Ticket already resolved");
        
        // Prepare ciphertext for verification
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(supportTickets[ticketId].encryptedMessage);
        
        // Verify decryption proof
        FHE.checkSignatures(cts, abiEncodedClearMessage, decryptionProof);
        
        // Decode decrypted message
        uint32 decodedMessage = abi.decode(abiEncodedClearMessage, (uint32));
        
        // Update ticket status and store decrypted message
        supportTickets[ticketId].resolved = true;
        supportTickets[ticketId].decryptedMessage = decodedMessage;
        
        // Emit ticket resolution event
        emit TicketResolved(ticketId, decodedMessage);
    }
    
    // Get encrypted message for a ticket
    function getEncryptedMessage(uint256 ticketId) external view returns (euint32) {
        require(ticketIds[ticketId] == ticketId, "Ticket does not exist");
        return supportTickets[ticketId].encryptedMessage;
    }
    
    // Get full ticket details
    function getTicket(uint256 ticketId) external view returns (
        address customerAddress,
        uint256 timestamp,
        bool resolved,
        uint32 decryptedMessage
    ) {
        require(ticketIds[ticketId] == ticketId, "Ticket does not exist");
        SupportTicket storage ticket = supportTickets[ticketId];
        
        return (
            ticket.customerAddress,
            ticket.timestamp,
            ticket.resolved,
            ticket.decryptedMessage
        );
    }
    
    // Get total number of tickets
    function getTotalTickets() external view returns (uint256) {
        return ticketIds.length;
    }
    
    // Check if contract is available
    function isAvailable() public pure returns (bool) {
        return true;
    }
}