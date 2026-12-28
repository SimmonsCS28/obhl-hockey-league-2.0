package com.obhl.league.repository;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.obhl.league.model.DraftSave;

import jakarta.persistence.LockModeType;

@Repository
public interface DraftSaveRepository extends JpaRepository<DraftSave, Long> {

    /** Holds the row until the transaction ends, so a draft cannot be finalized twice at once. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT d FROM DraftSave d WHERE d.id = :id")
    Optional<DraftSave> findForUpdate(@Param("id") Long id);

    /**
     * Resolve a read-only share link. Matched on the SHA-256 hex of the presented token against
     * the unique partial index from migration 060, so this is an index hit rather than a scan --
     * it is called on every poll by every watching GM.
     */
    Optional<DraftSave> findByShareTokenHash(String shareTokenHash);
}
