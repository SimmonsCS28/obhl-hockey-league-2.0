package com.obhl.gateway.dto;

import java.util.List;

import com.obhl.gateway.service.PersonService;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class GeneratePreviewDTO {

    /** Everybody in a current season without an account, except the ones below. */
    private List<PersonService.WithoutAccount> toCreate;

    /** Somebody with the same name is already here. No account is made until that is answered. */
    private List<PersonService.Pair> maybeSame;
}
